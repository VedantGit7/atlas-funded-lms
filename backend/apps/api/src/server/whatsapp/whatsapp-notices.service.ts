import { randomUUID } from "node:crypto";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import { outbox } from "@atlas/events";
import { getTenantBranding } from "@atlas/domain-branding/repositories/branding.repository";
import { LEARNER_NOTIFICATION_DEFAULTS } from "../notifications/learner-notification.defaults";
import {
  fillWhatsappTemplate,
  whatsappFieldValues,
  whatsappTemplateFieldCount,
} from "./whatsapp.schemas";
import {
  WHATSAPP_COMMON_NOTICE_FIELDS,
  WHATSAPP_NOTICE_KEYS,
  WHATSAPP_OPT_IN_CONSENT_TEXT,
  updateWhatsappNoticeSettingBodySchema,
  updateWhatsappOptInBodySchema,
  whatsappNoticeSettingResponseSchema,
  whatsappNoticeSettingsResponseSchema,
  whatsappOptInResponseSchema,
  type WhatsappNoticeKey,
  type WhatsappNoticeSettingDto,
} from "./whatsapp-notices.schemas";
import {
  WHATSAPP_NOTICE_REQUESTED_EVENT,
  whatsappNoticePayloadSchema,
} from "./whatsapp-notices.events";
import { whatsappRepository, type WhatsappTemplateRow } from "./whatsapp.repository";

/**
 * Learner notices by WhatsApp (competitor plan #16, #18).
 *
 * A notice goes by WhatsApp only when all of these hold: the academy turned it
 * on for that notice, chose a template Meta approved with the right number of
 * fill-in fields, and WhatsApp is connected; and the learner agreed to WhatsApp
 * messages and gave a number. It is an extra copy: the inbox notice and the
 * email still go as before.
 */

function validationError(message: string) {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

type Ctx = { tenantId: string; requestId: string; actorMembershipId?: string | null };

type OptInRow = {
  phone: string;
  status: string;
  opted_in_at: Date;
  opted_out_at: Date | null;
};

type SettingRow = {
  notice_key: string;
  is_enabled: boolean;
  template_id: string | null;
  field_keys: string[];
  updated_at: Date;
};

async function findOptIn(tx: TenantTx, membershipId: string): Promise<OptInRow | null> {
  const rows = await tx.$queryRaw<OptInRow[]>`
    select phone, status, opted_in_at, opted_out_at
    from whatsapp_opt_ins
    where membership_id = ${membershipId}::uuid
    limit 1
  `;
  return rows[0] ?? null;
}

async function anyNoticeEnabled(tx: TenantTx): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ on: boolean }>>`
    select exists (
      select 1 from whatsapp_notice_settings s
      join whatsapp_connections c on c.tenant_id = s.tenant_id and c.status = 'CONNECTED'
      where s.is_enabled and s.template_id is not null
    ) as on
  `;
  return rows[0]?.on === true;
}

function optInDto(row: OptInRow | null, available: boolean) {
  const optedIn = row?.status === "OPTED_IN";
  return whatsappOptInResponseSchema.parse({
    data: {
      optedIn,
      phone: row?.phone ?? null,
      optedInAt: optedIn ? row.opted_in_at.toISOString() : null,
      optedOutAt: row?.opted_out_at ? row.opted_out_at.toISOString() : null,
      available,
      consentText: WHATSAPP_OPT_IN_CONSENT_TEXT,
    },
  });
}

// ---- learner opt-in -------------------------------------------------------

export async function getMyWhatsappOptIn(tx: TenantTx, ctx: ServiceCtx) {
  const [row, available] = await Promise.all([
    findOptIn(tx, ctx.actorMembershipId),
    anyNoticeEnabled(tx),
  ]);
  return optInDto(row, available);
}

/**
 * Turns WhatsApp notices on (with a number and the learner's agreement) or
 * off. The row is kept when they stop, as the record that they did.
 */
export async function updateMyWhatsappOptIn(tx: TenantTx, ctx: ServiceCtx, rawBody: unknown) {
  const body = updateWhatsappOptInBodySchema.parse(rawBody);
  if (body.optedIn) {
    await tx.$executeRaw`
      insert into whatsapp_opt_ins (
        id, tenant_id, membership_id, phone, status, consent_text, opted_in_at, opted_out_at
      ) values (
        ${randomUUID()}::uuid,
        current_setting('app.tenant_id', true)::uuid,
        ${ctx.actorMembershipId}::uuid,
        ${body.phone},
        'OPTED_IN',
        ${WHATSAPP_OPT_IN_CONSENT_TEXT},
        now(),
        null
      )
      on conflict (tenant_id, membership_id) do update set
        phone = excluded.phone,
        status = 'OPTED_IN',
        consent_text = excluded.consent_text,
        -- A new agreement (after stopping, or to a new number) gets a new date.
        opted_in_at = case
          when whatsapp_opt_ins.status = 'OPTED_IN' and whatsapp_opt_ins.phone = excluded.phone
            then whatsapp_opt_ins.opted_in_at
          else now()
        end,
        opted_out_at = null,
        updated_at = now()
    `;
  } else {
    await tx.$executeRaw`
      update whatsapp_opt_ins
      set status = 'OPTED_OUT', opted_out_at = now(), updated_at = now()
      where membership_id = ${ctx.actorMembershipId}::uuid and status = 'OPTED_IN'
    `;
  }
  return getMyWhatsappOptIn(tx, ctx);
}

// ---- admin notice settings ------------------------------------------------

function noticeFields(key: WhatsappNoticeKey) {
  return [
    ...LEARNER_NOTIFICATION_DEFAULTS[key].variables.map((variable) => ({
      key: variable.key,
      sample: variable.sample,
      description: variable.description,
    })),
    ...WHATSAPP_COMMON_NOTICE_FIELDS.map((field) => ({ ...field })),
  ];
}

/** Why a notice can't go by WhatsApp yet, or null when it can. */
function settingProblem(args: {
  connected: boolean;
  setting: SettingRow | null;
  template: WhatsappTemplateRow | null;
  fieldKeys: readonly string[];
  allowedKeys: readonly string[];
}): string | null {
  if (!args.setting?.is_enabled) return null;
  if (!args.connected) return "Connect WhatsApp first.";
  if (!args.setting.template_id || !args.template) return "Choose a template.";
  if (args.template.status !== "APPROVED") return "The template is waiting for Meta's approval.";
  const count = whatsappTemplateFieldCount(args.template.body);
  if (count === null) return "The template's fill-in fields are not numbered 1, 2, 3.";
  if (args.fieldKeys.length !== count) return "Choose a value for each fill-in field.";
  if (args.fieldKeys.some((key) => !args.allowedKeys.includes(key))) {
    return "One of the chosen values is no longer available. Choose again.";
  }
  return null;
}

function sampleValues(key: WhatsappNoticeKey, fieldKeys: readonly string[]): string[] {
  const samples = new Map(noticeFields(key).map((field) => [field.key, field.sample]));
  return fieldKeys.map((fieldKey) => samples.get(fieldKey) ?? "");
}

async function listSettingRows(tx: TenantTx): Promise<Map<string, SettingRow>> {
  const rows = await tx.$queryRaw<SettingRow[]>`
    select notice_key, is_enabled, template_id::text, field_keys, updated_at
    from whatsapp_notice_settings
  `;
  return new Map(rows.map((row) => [row.notice_key, row]));
}

function toSettingDto(args: {
  key: WhatsappNoticeKey;
  connected: boolean;
  setting: SettingRow | null;
  templates: Map<string, WhatsappTemplateRow>;
}): WhatsappNoticeSettingDto {
  const defaults = LEARNER_NOTIFICATION_DEFAULTS[args.key];
  const fields = noticeFields(args.key);
  const template = args.setting?.template_id
    ? (args.templates.get(args.setting.template_id) ?? null)
    : null;
  const fieldKeys = args.setting?.field_keys ?? [];
  return {
    key: args.key,
    name: defaults.name,
    description: defaults.description,
    fields,
    enabled: args.setting?.is_enabled ?? false,
    templateId: template ? template.id : null,
    fieldKeys,
    preview: template
      ? fillWhatsappTemplate(template.body, sampleValues(args.key, fieldKeys))
      : null,
    problem: settingProblem({
      connected: args.connected,
      setting: args.setting,
      template,
      fieldKeys,
      allowedKeys: fields.map((field) => field.key),
    }),
    updatedAt: args.setting ? args.setting.updated_at.toISOString() : null,
  };
}

export async function listWhatsappNoticeSettings(tx: TenantTx, _ctx: ServiceCtx) {
  const [connection, settings, templateRows, optedIn] = await Promise.all([
    whatsappRepository.getConnection(tx),
    listSettingRows(tx),
    whatsappRepository.listTemplates(tx),
    tx.$queryRaw<Array<{ count: number }>>`
      select count(*)::int as count from whatsapp_opt_ins where status = 'OPTED_IN'
    `,
  ]);
  const connected = connection?.status === "CONNECTED";
  const templates = new Map(templateRows.map((row) => [row.id, row]));
  return whatsappNoticeSettingsResponseSchema.parse({
    data: {
      connected,
      optedInCount: optedIn[0]?.count ?? 0,
      notices: WHATSAPP_NOTICE_KEYS.map((key) =>
        toSettingDto({ key, connected, setting: settings.get(key) ?? null, templates }),
      ),
      templates: templateRows
        .filter((row) => row.status === "APPROVED")
        .map((row) => ({
          id: row.id,
          name: row.name,
          language: row.language,
          status: row.status,
          body: row.body,
          fieldCount: whatsappTemplateFieldCount(row.body) ?? 0,
        })),
    },
  });
}

export async function updateWhatsappNoticeSetting(
  tx: TenantTx,
  ctx: ServiceCtx,
  key: WhatsappNoticeKey,
  rawBody: unknown,
) {
  const body = updateWhatsappNoticeSettingBodySchema.parse(rawBody);
  const allowed = noticeFields(key).map((field) => field.key);
  const unknown = body.fieldKeys.find((fieldKey) => !allowed.includes(fieldKey));
  if (unknown) throw validationError(`"${unknown}" is not a value this notice has.`);

  const template = body.templateId
    ? await whatsappRepository.findTemplate(tx, body.templateId)
    : null;
  if (body.templateId && !template) throw validationError("Template not found.");
  if (template && template.status !== "APPROVED") {
    throw validationError("Choose a template that Meta has approved.");
  }
  if (template) {
    const count = whatsappTemplateFieldCount(template.body);
    if (count === null) {
      throw validationError("This template's fill-in fields are not numbered 1, 2, 3.");
    }
    if (body.fieldKeys.length !== count) {
      throw validationError(
        count === 0
          ? "This template has no fill-in fields, so choose no values."
          : `Choose a value for each of the template's ${String(count)} fill-in fields.`,
      );
    }
  }
  if (body.enabled) {
    const connection = await whatsappRepository.getConnection(tx);
    if (connection?.status !== "CONNECTED") {
      throw validationError("Connect WhatsApp before turning on WhatsApp notices.");
    }
    if (!template) throw validationError("Choose a template before turning this on.");
  }

  const before = (await listSettingRows(tx)).get(key) ?? null;
  const fieldKeys = template ? body.fieldKeys : [];
  await tx.$executeRaw`
    insert into whatsapp_notice_settings (
      id, tenant_id, notice_key, is_enabled, template_id, field_keys, updated_by_membership_id
    ) values (
      ${randomUUID()}::uuid,
      current_setting('app.tenant_id', true)::uuid,
      ${key},
      ${body.enabled},
      ${template ? template.id : null}::uuid,
      ${fieldKeys}::text[],
      ${ctx.actorMembershipId}::uuid
    )
    on conflict (tenant_id, notice_key) do update set
      is_enabled = excluded.is_enabled,
      template_id = excluded.template_id,
      field_keys = excluded.field_keys,
      updated_by_membership_id = excluded.updated_by_membership_id,
      updated_at = now()
  `;

  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "whatsapp.notice_setting_updated",
      target: { type: "tenant_config", id: ctx.tenantId },
      before: before
        ? {
            enabled: before.is_enabled,
            templateId: before.template_id,
            fieldKeys: before.field_keys,
          }
        : null,
      after: { enabled: body.enabled, templateId: template?.id ?? null, fieldKeys },
      reason: null,
      metadata: { notice: key },
    },
  );

  const [connection, settings] = await Promise.all([
    whatsappRepository.getConnection(tx),
    listSettingRows(tx),
  ]);
  const templates = new Map(template ? [[template.id, template]] : []);
  return whatsappNoticeSettingResponseSchema.parse({
    data: toSettingDto({
      key,
      connected: connection?.status === "CONNECTED",
      setting: settings.get(key) ?? null,
      templates,
    }),
  });
}

// ---- sending --------------------------------------------------------------

/**
 * Queues the WhatsApp copy of a learner notice for those of `membershipIds`
 * who agreed to WhatsApp messages. Called by `notifyLearners` in the same
 * transaction as the inbox notice, so only new notices are ever sent: no past
 * notice is sent again when this is switched on.
 *
 * @returns how many WhatsApp messages were queued
 */
export async function queueWhatsappNotices(
  tx: TenantTx,
  ctx: Ctx,
  args: {
    key: WhatsappNoticeKey;
    occurrence: string;
    membershipIds: readonly string[];
    variables: Record<string, string>;
  },
): Promise<number> {
  if (args.membershipIds.length === 0) return 0;
  const setting = (await listSettingRows(tx)).get(args.key);
  if (!setting?.is_enabled || !setting.template_id) return 0;

  const [connection, template] = await Promise.all([
    whatsappRepository.getConnection(tx),
    whatsappRepository.findTemplate(tx, setting.template_id),
  ]);
  if (connection?.status !== "CONNECTED" || !template || template.status !== "APPROVED") return 0;
  if (whatsappTemplateFieldCount(template.body) !== setting.field_keys.length) return 0;

  const recipients = await tx.$queryRaw<
    Array<{ membership_id: string; phone: string; display_name: string | null }>
  >`
    select o.membership_id::text, o.phone, mp.display_name
    from whatsapp_opt_ins o
    join memberships m on m.id = o.membership_id and m.tenant_id = o.tenant_id
    left join member_profiles mp
      on mp.membership_id = o.membership_id and mp.tenant_id = o.tenant_id and mp.deleted_at is null
    where o.membership_id = any(${[...args.membershipIds]}::uuid[])
      and o.status = 'OPTED_IN'
      and m.status = 'ACTIVE'
  `;
  if (recipients.length === 0) return 0;

  const branding = setting.field_keys.includes("academyName") ? await getTenantBranding(tx) : null;
  const academyName = branding ? (branding.public_name ?? branding.display_name).trim() : "";

  let queued = 0;
  for (const recipient of recipients) {
    const values: Record<string, string> = {
      ...args.variables,
      learnerName: recipient.display_name?.trim().split(/\s+/)[0] ?? "there",
      academyName: academyName || "Your academy",
    };
    // Cleaned for Meta: one line, never empty, and short enough to send.
    const params = whatsappFieldValues(
      template.body,
      setting.field_keys.map((fieldKey) => values[fieldKey] ?? ""),
    );
    const idempotencyKey = `whatsapp.notice:${args.key}:${args.occurrence}:${recipient.membership_id}`;
    await outbox.publish(tx, {
      ctx: {
        tenantId: ctx.tenantId,
        actorMembershipId: ctx.actorMembershipId ?? null,
        requestId: ctx.requestId,
      },
      eventType: WHATSAPP_NOTICE_REQUESTED_EVENT,
      aggregateType: "whatsapp_notice",
      aggregateId: recipient.membership_id,
      idempotencyKey,
      payload: whatsappNoticePayloadSchema.parse({
        noticeKey: args.key,
        membershipId: recipient.membership_id,
        phone: recipient.phone,
        learnerName: recipient.display_name,
        templateId: template.id,
        templateName: template.name,
        language: template.language,
        params,
        text: fillWhatsappTemplate(template.body, params),
        requestedAt: new Date().toISOString(),
      }),
    });
    queued += 1;
  }
  return queued;
}
