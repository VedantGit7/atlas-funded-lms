import { createHash } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import { getTenantBranding } from "@atlas/domain-branding/repositories/branding.repository";
import { resolveTenantPublicSiteUrl } from "../../lib/account-security-orchestrator";
import { renderSystemEmailText } from "../system-email/system-email.catalog";
import { resolveSystemEmailForSend } from "../system-email/system-email.service";
import { LEARNER_NOTIFICATION_DEFAULTS } from "./learner-notification.defaults";
import type { LearnerEmailNotificationKey } from "./notification.events";
import { notificationRepository } from "./notification.repository";
import { buildSafeInboxPayload, publishNotificationQueuedEvent } from "./notification.service";
import { escapeHtml } from "./security-notification.templates";
import { queueWhatsappNotices } from "../whatsapp/whatsapp-notices.service";

/**
 * Learner notifications (QA review 2 Stage 3.6, H17, H32; S3.7): enrolled,
 * new lessons, work marked. Each goes to the learner's inbox and, unless the
 * academy switched the email off in System emails or the learner turned it
 * off in their settings, by email through the `notification.queued` path.
 * Every notice and email is keyed by the occurrence and the learner, so a
 * retry never sends one twice. Learners who agreed to WhatsApp messages also
 * get a WhatsApp copy when the academy turned that on for the notice
 * (competitor plan #16, #18).
 */

type Ctx = { tenantId: string; requestId: string };

const DEFAULT_ACADEMY_NAME = "Your academy";

/** Stable ids for the built-in email of each kind, used until the academy edits it. */
const BUILT_IN_TEMPLATE_IDS: Record<LearnerEmailNotificationKey, string> = {
  "learning.enrolled": "00000000-0000-4000-8000-0000000000d1",
  "learning.lesson_added": "00000000-0000-4000-8000-0000000000d2",
  "learning.work_graded": "00000000-0000-4000-8000-0000000000d3",
  "learning.reward_coupon": "00000000-0000-4000-8000-0000000000d4",
  "learning.batch_seat": "00000000-0000-4000-8000-0000000000d5",
  "learning.result_reviewed": "00000000-0000-4000-8000-0000000000d6",
};

/** A UUID derived from text, so the same notice always gets the same id. */
export function uuidFromKey(key: string): string {
  const hex = createHash("sha256").update(key).digest("hex");
  const variant = ((Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The learner email, in the academy's name, with one button. */
export function buildLearnerEmailHtml(args: {
  academyName: string | null;
  title: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string | null;
}): string {
  const academy = args.academyName?.trim() || DEFAULT_ACADEMY_NAME;
  const paragraphs = args.body
    .split(/\n{2,}/)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#334155;">${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
  const button = args.buttonUrl
    ? `<a href="${escapeHtml(args.buttonUrl)}" style="display:inline-block;margin-top:12px;background:#0f172a;color:#ffffff;font-size:15px;font-weight:700;line-height:48px;padding:0 28px;border-radius:10px;text-decoration:none;">${escapeHtml(args.buttonLabel)}</a>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(args.title)}</title></head>
<body style="margin:0;padding:40px 16px;background:#f1f5f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;">
    <tr><td style="background:#0f172a;padding:28px 40px;color:#ffffff;font-size:20px;font-weight:700;">${escapeHtml(academy)}</td></tr>
    <tr><td style="padding:36px 40px;">
      <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:#0f172a;">${escapeHtml(args.title)}</h1>
      ${paragraphs}
      ${button}
    </td></tr>
  </table>
</body>
</html>`;
}

type RecipientSettings = {
  membershipId: string;
  emailOn: boolean;
  inAppOn: boolean;
};

/** Active members among `membershipIds`, with their settings for this kind of notice. */
async function recipientSettings(
  tx: TenantTx,
  membershipIds: readonly string[],
  category: string,
): Promise<RecipientSettings[]> {
  if (membershipIds.length === 0) return [];
  const rows = await tx.$queryRaw<
    Array<{ membership_id: string; email_on: boolean; in_app_on: boolean }>
  >`
    select
      m.id::text as membership_id,
      coalesce(np.email_enabled, true) as email_on,
      coalesce(np.in_app_enabled, true) as in_app_on
    from memberships m
    left join member_notification_preferences np
      on np.membership_id = m.id
     and np.tenant_id = m.tenant_id
     and np.category_key = ${category}
    where m.id = any(${[...membershipIds]}::uuid[])
      and m.status = 'ACTIVE'
      and coalesce(np.enabled, true)
  `;
  return rows.map((row) => ({
    membershipId: row.membership_id,
    emailOn: row.email_on,
    inAppOn: row.in_app_on,
  }));
}

async function siteUrlFor(tx: TenantTx, tenantId: string): Promise<string | null> {
  try {
    return await resolveTenantPublicSiteUrl(tx, tenantId);
  } catch {
    return null;
  }
}

/**
 * Sends one kind of learner notice to some learners.
 *
 * @param occurrence what happened, unique per event (an enrolment id, a
 *   grading task, a set of lessons going live)
 * @returns how many inbox notices, emails and WhatsApp messages were queued
 */
export async function notifyLearners(
  tx: TenantTx,
  ctx: Ctx,
  args: {
    key: LearnerEmailNotificationKey;
    occurrence: string;
    membershipIds: readonly string[];
    variables: Record<string, string>;
    actionPath: string;
  },
): Promise<{ inApp: number; emails: number; whatsapp: number }> {
  const recipients = await recipientSettings(tx, args.membershipIds, args.key);
  if (recipients.length === 0) return { inApp: 0, emails: 0, whatsapp: 0 };

  const defaults = LEARNER_NOTIFICATION_DEFAULTS[args.key];
  const systemEmail = await resolveSystemEmailForSend(tx, ctx.tenantId, args.key);
  const fill = (template: string) => renderSystemEmailText(template, args.variables);
  const title = fill(defaults.title);
  const body = fill(systemEmail?.body ?? defaults.body);
  const subject = fill(systemEmail?.subject ?? defaults.subject);
  const emailEnabled = systemEmail?.enabled !== false;

  const emailRecipients = emailEnabled ? recipients.filter((recipient) => recipient.emailOn) : [];
  let html: string | null = null;
  if (emailRecipients.length > 0) {
    const [branding, siteUrl] = await Promise.all([
      getTenantBranding(tx),
      siteUrlFor(tx, ctx.tenantId),
    ]);
    html = buildLearnerEmailHtml({
      academyName: branding ? (branding.public_name ?? branding.display_name) : null,
      title,
      body,
      buttonLabel: defaults.buttonLabel,
      buttonUrl: siteUrl ? `${siteUrl.replace(/\/$/, "")}${args.actionPath}` : null,
    });
  }

  let inApp = 0;
  let emails = 0;
  for (const recipient of recipients) {
    const occurrenceKey = `${args.key}:${args.occurrence}:${recipient.membershipId}`;
    if (recipient.inAppOn) {
      const idempotencyKey = `learner-notice:${occurrenceKey}`;
      const existing = await notificationRepository.findDispatchByIdempotencyKey(tx, {
        tenantId: ctx.tenantId,
        idempotencyKey,
      });
      if (!existing) {
        await notificationRepository.insertDispatch(tx, {
          tenantId: ctx.tenantId,
          membershipId: recipient.membershipId,
          channel: "in_app",
          templateKey: args.key,
          destination: null,
          idempotencyKey,
          status: "SENT",
          payloadJson: buildSafeInboxPayload({ title, body, actionPath: args.actionPath }),
          sentAt: new Date(),
        });
        inApp += 1;
      }
    }
    if (html && emailEnabled && recipient.emailOn) {
      // The queued event's own idempotency key is per source event and
      // template, so the source event id must differ per learner.
      await publishNotificationQueuedEvent(tx, ctx, {
        channel: "email",
        templateId: systemEmail?.templateId ?? BUILT_IN_TEMPLATE_IDS[args.key],
        templateKey: args.key,
        membershipId: recipient.membershipId,
        sourceEventId: uuidFromKey(occurrenceKey),
        renderedPayload: { title, body: html, actionPath: args.actionPath, emailSubject: subject },
      });
      emails += 1;
    }
  }
  // A learner who switched this kind of notice off gets no WhatsApp copy either.
  const whatsapp = await queueWhatsappNotices(tx, ctx, {
    key: args.key,
    occurrence: args.occurrence,
    membershipIds: recipients.map((recipient) => recipient.membershipId),
    variables: args.variables,
  });
  return { inApp, emails, whatsapp };
}
