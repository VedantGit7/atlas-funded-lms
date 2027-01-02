import { z } from "zod";
import { auditWriter } from "@atlas/audit";
import { batchesRepository } from "@atlas/domain/batches/batches.repository";
import { requestSeatFromApplication } from "../batch-seats/batch-seats.service";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import { outbox } from "@atlas/events";
import {
  createMarketingFormBodySchema,
  deleteMarketingFormBodySchema,
  deleteMarketingFormResponseSchema,
  FORM_CHOICE_FIELD_TYPES,
  formFieldSchema,
  marketingContactsListQuerySchema,
  contactFollowUpResponseSchema,
  updateContactFollowUpBodySchema,
  marketingContactsListResponseSchema,
  marketingFormResponseSchema,
  marketingFormSubmissionsResponseSchema,
  marketingFormsListQuerySchema,
  marketingFormsListResponseSchema,
  publicMarketingFormResponseSchema,
  publicSubmitFormBodySchema,
  publicSubmitFormResponseSchema,
  updateMarketingFormAppearanceBodySchema,
  updateMarketingFormBasicsBodySchema,
  updateMarketingFormFieldsBodySchema,
} from "./marketing-forms.schemas";
import {
  defaultLeadFields,
  defaultSignupFields,
  marketingFormsRepository,
  parseFields,
  type FormField,
  type MarketingFormRow,
} from "./marketing-forms.repository";
import { leadSignalsOf, mergeLeadMetadata, readLeadMetadata } from "./lead-signals";

function notFound(message = "Form not found.") {
  return new AtlasHttpError({ code: "PERMISSION_DENIED", status: 404, message });
}

function validationError(message: string) {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

function sharePath(token: string) {
  return `/f/${token}`;
}

function toDto(row: MarketingFormRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status as "DRAFT" | "LIVE" | "UNPUBLISHED",
    kind: row.kind as "LEAD" | "SIGNUP",
    shareToken: row.share_token,
    sharePath: sharePath(row.share_token),
    googleSignupEnabled: row.google_signup_enabled,
    batchId: row.batch_id ?? null,
    buttonText: row.button_text,
    buttonColor: row.button_color,
    buttonTextColor: row.button_text_color,
    thankYouHtml: row.thank_you_html,
    redirectEnabled: row.redirect_enabled,
    redirectUrl: row.redirect_url,
    fields: ensureSystemFields(formKind(row), parseFields(row.fields_json)).map((field) =>
      formFieldSchema.parse(field),
    ),
    submissionCount: Number(row.submission_count ?? 0),
    publishedAt: row.published_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function requireForm(tx: TenantTx, id: string) {
  const row = await marketingFormsRepository.findById(tx, id);
  if (!row) throw notFound();
  return row;
}

function assertEditable(row: MarketingFormRow) {
  if (row.status === "LIVE") {
    throw validationError("Unpublish the form before editing fields or appearance.");
  }
}

function formKind(row: MarketingFormRow): "LEAD" | "SIGNUP" {
  return row.kind === "SIGNUP" ? "SIGNUP" : "LEAD";
}

const CHOICE_TYPES = new Set<string>(FORM_CHOICE_FIELD_TYPES);

/** Choice fields keep their options (at least one); other fields drop them. */
function normalizeFieldsForSave(fields: FormField[]): FormField[] {
  const keys = new Set<string>();
  return fields.map((field) => {
    if (keys.has(field.key)) {
      throw validationError(`Two fields use the key "${field.key}". Remove one of them.`);
    }
    keys.add(field.key);
    if (CHOICE_TYPES.has(field.fieldType)) {
      const options = [...new Set((field.options ?? []).map((option) => option.trim()))].filter(
        Boolean,
      );
      if (options.length === 0) {
        throw validationError(`Add at least one option to "${field.label}".`);
      }
      return { ...field, options };
    }
    const { options: _options, ...rest } = field;
    return rest;
  });
}

function ensureSystemFields(kind: "LEAD" | "SIGNUP", fields: FormField[]): FormField[] {
  const defaults = kind === "SIGNUP" ? defaultSignupFields() : defaultLeadFields();
  const byKey = new Map(fields.map((field) => [field.key, field]));
  for (const system of defaults) {
    const existing = byKey.get(system.key);
    byKey.set(system.key, {
      ...system,
      ...(existing
        ? {
            label: existing.label || system.label,
            placeholder: existing.placeholder ?? system.placeholder,
            sortOrder: existing.sortOrder,
          }
        : {}),
      required: true,
      isSystem: true,
      fieldType: system.fieldType,
    });
  }
  return [...byKey.values()].sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function listMarketingForms(tx: TenantTx, _ctx: ServiceCtx, rawQuery: unknown) {
  const query = marketingFormsListQuerySchema.parse(rawQuery ?? {});
  const [rows, summary] = await Promise.all([
    marketingFormsRepository.list(tx, {
      status: query.status,
      ...(query.q ? { q: query.q } : {}),
      limit: query.limit,
    }),
    marketingFormsRepository.countByStatus(tx),
  ]);
  return marketingFormsListResponseSchema.parse({
    data: {
      items: rows.map(toDto),
      summary,
    },
  });
}

export async function getMarketingForm(tx: TenantTx, _ctx: ServiceCtx, id: string) {
  return marketingFormResponseSchema.parse({ data: toDto(await requireForm(tx, id)) });
}

export async function createMarketingForm(tx: TenantTx, ctx: ServiceCtx, rawBody: unknown) {
  const body = createMarketingFormBodySchema.parse(rawBody);
  const kind = body.kind;
  const id = await marketingFormsRepository.insert(tx, {
    title: body.title,
    description: body.description ?? null,
    kind,
    fields: kind === "SIGNUP" ? defaultSignupFields() : defaultLeadFields(),
    createdByMembershipId: ctx.actorMembershipId,
  });
  return marketingFormResponseSchema.parse({ data: toDto(await requireForm(tx, id)) });
}

/** A batch a form can send applications to: it must exist and belong to a course. */
async function linkableBatchId(tx: TenantTx, batchId: string | null): Promise<string | null> {
  if (!batchId) return null;
  const batch = await batchesRepository.findBatchById(tx, batchId);
  if (!batch) throw validationError("Choose a batch that still exists.");
  if (!batch.course_id)
    throw validationError("Link the batch to a course before taking applications.");
  return batch.id;
}

export async function updateMarketingFormBasics(
  tx: TenantTx,
  _ctx: ServiceCtx,
  id: string,
  rawBody: unknown,
) {
  const body = updateMarketingFormBasicsBodySchema.parse(rawBody);
  const existing = await requireForm(tx, id);
  await marketingFormsRepository.updateBasics(tx, {
    id,
    title: body.title,
    description: body.description ?? null,
    googleSignupEnabled:
      existing.kind === "SIGNUP"
        ? (body.googleSignupEnabled ?? existing.google_signup_enabled)
        : false,
    batchId:
      body.batchId !== undefined ? await linkableBatchId(tx, body.batchId) : existing.batch_id,
  });
  return marketingFormResponseSchema.parse({ data: toDto(await requireForm(tx, id)) });
}

export async function updateMarketingFormFields(
  tx: TenantTx,
  _ctx: ServiceCtx,
  id: string,
  rawBody: unknown,
) {
  const body = updateMarketingFormFieldsBodySchema.parse(rawBody);
  const existing = await requireForm(tx, id);
  assertEditable(existing);
  const fields = ensureSystemFields(formKind(existing), normalizeFieldsForSave(body.fields));
  await marketingFormsRepository.updateFields(tx, { id, fields });
  return marketingFormResponseSchema.parse({ data: toDto(await requireForm(tx, id)) });
}

export async function updateMarketingFormAppearance(
  tx: TenantTx,
  _ctx: ServiceCtx,
  id: string,
  rawBody: unknown,
) {
  const body = updateMarketingFormAppearanceBodySchema.parse(rawBody);
  const existing = await requireForm(tx, id);
  assertEditable(existing);
  await marketingFormsRepository.updateAppearance(tx, {
    id,
    buttonText: body.buttonText,
    buttonColor: body.buttonColor,
    buttonTextColor: body.buttonTextColor,
    thankYouHtml: body.thankYouHtml ?? null,
    redirectEnabled: body.redirectEnabled,
    redirectUrl: body.redirectEnabled ? (body.redirectUrl ?? null) : null,
  });
  return marketingFormResponseSchema.parse({ data: toDto(await requireForm(tx, id)) });
}

export async function publishMarketingForm(tx: TenantTx, _ctx: ServiceCtx, id: string) {
  const existing = await requireForm(tx, id);
  const fields = ensureSystemFields(formKind(existing), parseFields(existing.fields_json));
  if (!fields.some((field) => field.key === "email")) {
    throw validationError("Form must include an email field.");
  }
  const emptyChoice = fields.find(
    (field) => CHOICE_TYPES.has(field.fieldType) && (field.options ?? []).length === 0,
  );
  if (emptyChoice) {
    throw validationError(`Add at least one option to "${emptyChoice.label}" before publishing.`);
  }
  await marketingFormsRepository.setStatus(tx, id, "LIVE");
  return marketingFormResponseSchema.parse({ data: toDto(await requireForm(tx, id)) });
}

export async function unpublishMarketingForm(tx: TenantTx, _ctx: ServiceCtx, id: string) {
  await requireForm(tx, id);
  await marketingFormsRepository.setStatus(tx, id, "UNPUBLISHED");
  return marketingFormResponseSchema.parse({ data: toDto(await requireForm(tx, id)) });
}

export async function deleteMarketingForm(
  tx: TenantTx,
  _ctx: ServiceCtx,
  id: string,
  rawBody: unknown,
) {
  const body = deleteMarketingFormBodySchema.parse(rawBody);
  const existing = await requireForm(tx, id);
  if (existing.title.trim() !== body.titleConfirmation.trim()) {
    throw validationError("Title confirmation does not match.");
  }
  if (existing.status === "LIVE") {
    throw validationError("Unpublish the form before deleting it.");
  }
  const deleted = await marketingFormsRepository.deleteById(tx, id);
  if (!deleted) throw notFound();
  return deleteMarketingFormResponseSchema.parse({ data: { id, deleted: true as const } });
}

export async function listMarketingFormSubmissions(tx: TenantTx, _ctx: ServiceCtx, id: string) {
  await requireForm(tx, id);
  const rows = await marketingFormsRepository.listSubmissions(tx, id);
  return marketingFormSubmissionsResponseSchema.parse({
    data: {
      items: rows.map((row) => ({
        id: row.id,
        formId: row.form_id,
        contactId: row.contact_id,
        email: row.email,
        displayName: row.display_name,
        answers: (row.answers_json ?? {}) as Record<string, unknown>,
        source: row.source,
        createdAt: row.created_at.toISOString(),
      })),
    },
  });
}

export async function listMarketingContacts(tx: TenantTx, _ctx: ServiceCtx, rawQuery: unknown) {
  const query = marketingContactsListQuerySchema.parse(rawQuery ?? {});
  const filters = {
    ...(query.q ? { q: query.q } : {}),
    ...(query.tag ? { tag: query.tag } : {}),
    ...(query.followUp ? { followUp: query.followUp } : {}),
  };
  // One transaction, so one query at a time.
  const rows = await marketingFormsRepository.listContacts(tx, { ...filters, limit: query.limit });
  const totalCount = await marketingFormsRepository.countContacts(tx, filters);
  const followUpOpenCount = await marketingFormsRepository.countContacts(tx, { followUp: "open" });
  const tags = await marketingFormsRepository.listContactTags(tx);
  return marketingContactsListResponseSchema.parse({
    data: {
      items: rows.map((row) => {
        const associatedRaw = row.associated_forms_json;
        const associatedForms = Array.isArray(associatedRaw)
          ? associatedRaw
              .map((entry) => {
                if (!entry || typeof entry !== "object") return null;
                const record = entry as Record<string, unknown>;
                const id = typeof record["id"] === "string" ? record["id"] : null;
                const title = typeof record["title"] === "string" ? record["title"] : null;
                if (!id || !title) return null;
                return { id, title };
              })
              .filter((entry): entry is { id: string; title: string } => entry != null)
          : [];
        return {
          id: row.id,
          email: row.email,
          displayName: row.display_name,
          phone: row.phone,
          sourceFormId: row.source_form_id,
          source: row.source,
          submissionCount: Number(row.submission_count ?? 0),
          ...readLeadMetadata(row.metadata_json),
          associatedForms,
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
        };
      }),
      summary: { totalCount, followUpOpenCount, tags },
    },
  });
}

/** Mark a contact's call back as made, or open it again. */
export async function updateContactFollowUp(
  tx: TenantTx,
  ctx: ServiceCtx,
  contactId: string,
  rawBody: unknown,
) {
  const body = updateContactFollowUpBodySchema.parse(rawBody ?? {});
  const contact = await marketingFormsRepository.findContactById(tx, contactId);
  if (!contact) throw notFound("Contact not found.");
  const before = readLeadMetadata(contact.metadata_json);
  const now = new Date().toISOString();
  const followUp =
    body.status === "done"
      ? { status: "done" as const, requestedAt: before.followUp?.requestedAt ?? now, doneAt: now }
      : { status: "open" as const, requestedAt: before.followUp?.requestedAt ?? now, doneAt: null };
  await marketingFormsRepository.setContactFollowUp(tx, contactId, followUp);
  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action:
        body.status === "done" ? "marketing.contact.called" : "marketing.contact.call_reopened",
      target: { type: "marketing_contact", id: contactId },
      before: { followUp: before.followUp },
      after: { followUp },
      metadata: {},
    },
  );
  return contactFollowUpResponseSchema.parse({ data: { id: contactId, followUp } });
}

export async function getPublicMarketingForm(tx: TenantTx, token: string) {
  const row = await marketingFormsRepository.findByShareToken(tx, token);
  if (!row || row.status !== "LIVE") throw notFound("Form is not available.");
  const dto = toDto(row);
  return publicMarketingFormResponseSchema.parse({
    data: {
      title: dto.title,
      description: dto.description,
      kind: dto.kind,
      googleSignupEnabled: dto.googleSignupEnabled,
      buttonText: dto.buttonText,
      buttonColor: dto.buttonColor,
      buttonTextColor: dto.buttonTextColor,
      fields: dto.fields.map(({ isSystem: _isSystem, ...field }) => field),
    },
  });
}

function isBlankAnswer(value: unknown): boolean {
  return (
    value == null ||
    value === false ||
    (typeof value === "string" && value.trim() === "") ||
    (Array.isArray(value) && value.length === 0)
  );
}

const emailAnswerSchema = z.email();

/** One answer, checked against its field's type. Undefined means not answered. */
function readAnswer(field: FormField, raw: unknown): unknown {
  const label = field.label;
  if (isBlankAnswer(raw)) {
    if (field.required) {
      throw validationError(
        field.fieldType === "consent" ? `Tick "${label}" to continue.` : `${label} is required.`,
      );
    }
    return undefined;
  }
  const options = field.options ?? [];
  switch (field.fieldType) {
    case "consent":
      if (raw !== true && raw !== "true") throw validationError(`Tick "${label}" to continue.`);
      return true;
    case "checkboxes": {
      const values = (Array.isArray(raw) ? raw : [raw]).map((value) => String(value).trim());
      if (values.some((value) => !options.includes(value))) {
        throw validationError(`Choose from the options for ${label}.`);
      }
      return [...new Set(values)];
    }
    case "select":
    case "radio": {
      const value = String(raw).trim();
      if (!options.includes(value))
        throw validationError(`Choose one of the options for ${label}.`);
      return value;
    }
    case "number": {
      const value = typeof raw === "number" ? raw : Number(String(raw).trim());
      if (!Number.isFinite(value)) throw validationError(`${label} must be a number.`);
      return value;
    }
    case "date": {
      const value = String(raw).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
        throw validationError(`${label} must be a date.`);
      }
      return value;
    }
    case "email": {
      const value = String(raw).trim().toLowerCase();
      if (!emailAnswerSchema.safeParse(value).success) {
        throw validationError(`${label} must be an email address.`);
      }
      return value;
    }
    default:
      if (Array.isArray(raw) || typeof raw === "boolean") {
        throw validationError(`${label} must be text.`);
      }
      return String(raw).trim();
  }
}

const NAME_KEYS = ["name", "full_name", "first_name"];

/**
 * The contact's name: a field keyed name, or a text field labelled "name".
 * Contacts showed only an email because added fields get generated keys
 * (QA review 2, forms).
 */
function contactNameFrom(fields: FormField[], answers: Record<string, unknown>): string | null {
  for (const key of NAME_KEYS) {
    const value = answers[key];
    if (typeof value === "string" && value) return value;
  }
  const byLabel = fields.find(
    (field) =>
      field.fieldType === "text" &&
      /\bname\b/i.test(field.label) &&
      typeof answers[field.key] === "string",
  );
  return byLabel ? (answers[byLabel.key] as string) : null;
}

function contactPhoneFrom(fields: FormField[], answers: Record<string, unknown>): string | null {
  const field = fields.find(
    (entry) => entry.fieldType === "phone" && typeof answers[entry.key] === "string",
  );
  if (field) return answers[field.key] as string;
  return typeof answers["phone"] === "string" ? answers["phone"] : null;
}

export type PublicFormSubmission = {
  thankYouHtml: string | null;
  redirectUrl: string | null;
  /** Set for sign-up forms: who to send the academy's sign-up link to. */
  signup: { email: string; displayName: string } | null;
};

export function publicSubmitFormResponse(
  submission: PublicFormSubmission,
  signupEmailSent: boolean,
) {
  return publicSubmitFormResponseSchema.parse({
    data: {
      submitted: true as const,
      thankYouHtml: submission.thankYouHtml,
      redirectUrl: submission.redirectUrl,
      signupEmailSent,
    },
  });
}

export async function submitPublicMarketingForm(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  token: string,
  rawBody: unknown,
): Promise<PublicFormSubmission> {
  const body = publicSubmitFormBodySchema.parse(rawBody ?? {});
  const form = await marketingFormsRepository.findByShareToken(tx, token);
  if (!form || form.status !== "LIVE") throw notFound("Form is not available.");

  const kind = formKind(form);
  const fields = ensureSystemFields(kind, parseFields(form.fields_json));
  const answers: Record<string, unknown> = {};
  for (const field of fields) {
    const value = readAnswer(field, body.answers[field.key]);
    if (value !== undefined) answers[field.key] = value;
  }

  const emailRaw = answers["email"];
  const email = typeof emailRaw === "string" ? emailRaw.trim().toLowerCase() : "";
  if (!email || !emailAnswerSchema.safeParse(email).success) {
    throw validationError("A valid email is required.");
  }

  const displayName = contactNameFrom(fields, answers);
  if (kind === "SIGNUP" && (displayName?.trim().length ?? 0) < 2) {
    throw validationError("Enter your full name.");
  }
  const phone = contactPhoneFrom(fields, answers);

  const existingContact = await marketingFormsRepository.findContactByEmail(tx, email);
  const signals = leadSignalsOf(fields, answers);
  const contactId = await marketingFormsRepository.upsertContact(tx, {
    email,
    displayName,
    phone,
    sourceFormId: form.id,
    metadata: mergeLeadMetadata(existingContact?.metadata_json, { answers, kind, ...signals }),
  });

  const submissionId = await marketingFormsRepository.insertSubmission(tx, {
    formId: form.id,
    contactId,
    answers,
    source: body.source,
  });

  const membershipId = await marketingFormsRepository.findMembershipIdByEmail(tx, email);

  // An application form (competitor plan #19): the entry asks for a seat in
  // the linked batch, and staff approve or decline it from the batch.
  if (form.batch_id) {
    await requestSeatFromApplication(tx, {
      batchId: form.batch_id,
      email,
      name: displayName?.trim() || null,
      membershipId,
      submissionId,
    });
  }

  await outbox.publish(tx, {
    ctx: {
      tenantId: ctx.tenantId,
      actorMembershipId: membershipId,
      requestId: ctx.requestId,
    },
    eventType: "marketing.form_submitted",
    aggregateType: "marketing_form",
    aggregateId: form.id,
    payload: {
      formId: form.id,
      formTitle: form.title,
      submissionId,
      contactId,
      contactEmail: email,
      membershipId,
      answers,
      source: body.source,
    },
    idempotencyKey: `marketing.form_submitted:${submissionId}`,
  });

  return {
    thankYouHtml: form.thank_you_html,
    redirectUrl: form.redirect_enabled ? form.redirect_url : null,
    // Sign-up forms start the academy's real sign-up: the person gets the link
    // that finishes it, where they choose a password (QA review 2 H30). Before,
    // the form kept a password hash that nothing could sign in with.
    signup: kind === "SIGNUP" && displayName ? { email, displayName: displayName.trim() } : null,
  };
}
