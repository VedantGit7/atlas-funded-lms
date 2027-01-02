import { z } from "zod";
import type { TenantTx } from "@atlas/db";
import { outbox } from "@atlas/events";
import {
  OutboxDeliveryError,
  type OutboxHandler,
} from "@atlas/events/services/outbox-worker.service";
import { getTenantBranding } from "@atlas/domain-branding/repositories/branding.repository";
import { channelSender, getEmailProvider } from "../notifications/notification.email-provider";
import { escapeHtml } from "../notifications/security-notification.templates";
import { readTenantEmailChannel } from "../tenant-settings/tenant-settings.service";

/**
 * The seat decision email for someone who applied through a form and has no
 * account yet (competitor plan #19). A member hears through their notices;
 * an applicant without an account has no notices, so without this they would
 * never hear that they were turned down.
 *
 * Transactional (the person asked for a seat), so it goes from the academy's
 * transactional sender and is not stopped by the marketing-email switch.
 */
export const BATCH_SEAT_EMAIL_REQUESTED_EVENT = "batches.seat_email_requested";
export const BATCH_SEAT_EMAIL_DESTINATION = "batches.seat.email";

export const batchSeatEmailPayloadSchema = z
  .object({
    requestId: z.uuid(),
    idempotencyKey: z.string().min(1).max(200),
    to: z.email(),
    subject: z.string().min(1).max(300),
    body: z.string().min(1).max(100_000),
    fromName: z.string(),
    fromEmail: z.string(),
    replyToEmail: z.string().nullable(),
  })
  .strict();

const DEFAULT_ACADEMY_NAME = "Your academy";

export function buildBatchSeatEmail(args: {
  academyName: string | null;
  recipientName: string | null;
  outcome: string;
  message: string;
}): { subject: string; html: string } {
  const academy = args.academyName?.trim() || DEFAULT_ACADEMY_NAME;
  const subject = `${args.outcome}: ${academy}`;
  const greeting = args.recipientName?.trim() ? `Hi ${args.recipientName.trim()},` : "Hi,";

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:40px 16px;background:#f1f5f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;">
    <tr><td style="background:#0f172a;padding:28px 40px;color:#ffffff;font-size:20px;font-weight:700;">${escapeHtml(academy)}</td></tr>
    <tr><td style="padding:36px 40px;">
      <p style="margin:0 0 12px;font-size:16px;color:#334155;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#334155;">Thank you for applying. ${escapeHtml(args.message)}</p>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html };
}

/**
 * Queues the email in the same transaction as the decision, so a decision that
 * commits always has its email queued.
 */
export async function queueBatchSeatEmail(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string; actorMembershipId?: string | null },
  args: {
    seatRequestId: string;
    email: string;
    name: string | null;
    outcome: string;
    message: string;
  },
): Promise<void> {
  const [branding, channel] = await Promise.all([
    getTenantBranding(tx),
    readTenantEmailChannel(tx, "transactionalEmail"),
  ]);
  const { subject, html } = buildBatchSeatEmail({
    academyName: branding ? (branding.public_name ?? branding.display_name) : null,
    recipientName: args.name,
    outcome: args.outcome,
    message: args.message,
  });
  const idempotencyKey = `batches.seat_email:${args.seatRequestId}`;
  await outbox.publish(tx, {
    ctx: {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId ?? null,
      requestId: ctx.requestId,
    },
    eventType: BATCH_SEAT_EMAIL_REQUESTED_EVENT,
    aggregateType: "batch_seat_request",
    aggregateId: args.seatRequestId,
    idempotencyKey,
    payload: batchSeatEmailPayloadSchema.parse({
      requestId: args.seatRequestId,
      idempotencyKey,
      to: args.email,
      subject,
      body: html,
      fromName: channel.fromName,
      fromEmail: channel.fromEmail,
      replyToEmail: channel.replyToEmail,
    }),
  });
}

export const handleBatchSeatEmailOutboxEvent: OutboxHandler["handle"] = async (event) => {
  if (event.eventType !== BATCH_SEAT_EMAIL_REQUESTED_EVENT) return;
  if (!event.tenantId) throw new OutboxDeliveryError("permanent", "SEAT_EMAIL_TENANT_REQUIRED");
  const payload = batchSeatEmailPayloadSchema.parse(event.payload);

  const provider = getEmailProvider();
  if (!provider.isConfigured())
    throw new OutboxDeliveryError("permanent", "EMAIL_PROVIDER_NOT_CONFIGURED");
  try {
    await provider.send({
      tenantId: event.tenantId,
      to: payload.to,
      subject: payload.subject,
      body: payload.body,
      requestId: event.requestId,
      idempotencyKey: payload.idempotencyKey,
      ...channelSender({ fromName: payload.fromName, fromEmail: payload.fromEmail }),
      replyToEmail: payload.replyToEmail,
    });
  } catch (error) {
    if (error instanceof OutboxDeliveryError) throw error;
    // The provider may have accepted it; a retry could send it twice.
    throw new OutboxDeliveryError("reconciliation_required", "SEAT_EMAIL_ACCEPTANCE_UNKNOWN");
  }
};

export const batchSeatEmailOutboxHandlers: OutboxHandler[] = [
  {
    destinationKey: BATCH_SEAT_EMAIL_DESTINATION,
    // At most once: a crash mid-send must not email the person twice.
    retryOnCrash: false,
    handle: handleBatchSeatEmailOutboxEvent,
  },
];
