import { z } from "zod";
import type { TenantTx } from "@atlas/db";
import { outbox } from "@atlas/events";
import {
  OutboxDeliveryError,
  type OutboxHandler,
} from "@atlas/events/services/outbox-worker.service";
import { getTenantBranding } from "@atlas/domain-branding/repositories/branding.repository";
import { resolveTenantPublicSiteUrl } from "../../lib/account-security-orchestrator";
import { formatEventWhen } from "../marketing-events/marketing-event-time";
import { channelSender, getEmailProvider } from "../notifications/notification.email-provider";
import { notificationRepository } from "../notifications/notification.repository";
import { buildSafeInboxPayload } from "../notifications/notification.service";
import { escapeHtml } from "../notifications/security-notification.templates";
import { readTenantEmailChannel } from "../tenant-settings/tenant-settings.service";
import { shortLessonTitle } from "./lesson-title.contract";
import { lessonLiveSessionsRepository } from "./live-class-sessions.repository";
import {
  LIVE_CLASS_PROVIDER_LABELS,
  describeTimeUntil,
  dueLiveClassReminder,
  liveClassEnd,
  readStoredLiveClass,
  type LiveClassReminderKey,
  type StoredLiveClass,
} from "./live-class.contract";

/**
 * Live class reminders (QA review 1 M46; review 2 H18; S3.6).
 *
 * The worker calls `queueDueLiveClassReminders` for each academy every sweep.
 * For a class whose reminder ("1 day before", "1 hour before", "15 minutes
 * before") has come due, every learner enrolled in the course gets a notice in
 * their inbox and an email, unless they turned live class reminders off. The
 * reminders sent are recorded on the class's `live_sessions` row in the same
 * transaction, and each notice and email has its own idempotency key, so a
 * retried sweep never sends one twice.
 */

export const LIVE_CLASS_REMINDER_CATEGORY = "live_class.reminder";
export const LIVE_CLASS_REMINDER_TEMPLATE_KEY = "live_class.reminder";
export const LIVE_CLASS_EMAIL_REQUESTED_EVENT = "lessons.live_class_email_requested";
export const LIVE_CLASS_EMAIL_DESTINATION = "lessons.live_class.email";

export const liveClassEmailPayloadSchema = z
  .object({
    lessonId: z.uuid(),
    membershipId: z.uuid(),
    reminder: z.enum(["1d", "1h", "15m"]),
    idempotencyKey: z.string().min(1).max(200),
    to: z.email(),
    subject: z.string().min(1).max(300),
    body: z.string().min(1).max(100_000),
    fromName: z.string(),
    fromEmail: z.string(),
    replyToEmail: z.string().nullable(),
  })
  .strict();

type ClassLesson = {
  lessonId: string;
  lessonTitle: string;
  courseId: string;
  courseTitle: string;
  live: StoredLiveClass;
};

type Recipient = {
  membershipId: string;
  email: string | null;
  name: string | null;
  emailOn: boolean;
  inAppOn: boolean;
};

/** The lesson, if learners can see it now (lesson, section and course all live). */
async function findVisibleClassLesson(tx: TenantTx, lessonId: string): Promise<ClassLesson | null> {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      title: string;
      content_json: unknown;
      course_id: string;
      course_title: string;
    }>
  >`
    select l.id::text, l.title, l.content_json, c.id::text as course_id, c.title as course_title
    from lessons l
    inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
    inner join courses c on c.id = m.course_id and c.tenant_id = m.tenant_id
    where l.id = ${lessonId}::uuid
      and l.deleted_at is null and l.status = 'PUBLISHED'
      and m.deleted_at is null and m.status = 'PUBLISHED'
      and c.deleted_at is null and c.status = 'PUBLISHED'
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  const content =
    row.content_json && typeof row.content_json === "object"
      ? (row.content_json as Record<string, unknown>)
      : {};
  const live = readStoredLiveClass(content["live"]);
  if (!live?.startsAt) return null;
  return {
    lessonId: row.id,
    lessonTitle: row.title,
    courseId: row.course_id,
    courseTitle: row.course_title,
    live,
  };
}

/** Active learners in the course, with their live class reminder settings. */
async function listRecipients(tx: TenantTx, courseId: string): Promise<Recipient[]> {
  const rows = await tx.$queryRaw<
    Array<{
      membership_id: string;
      email: string | null;
      display_name: string | null;
      email_on: boolean;
      in_app_on: boolean;
    }>
  >`
    select
      e.membership_id::text,
      ap.email,
      mp.display_name,
      coalesce(np.email_enabled, true) as email_on,
      coalesce(np.in_app_enabled, true) as in_app_on
    from enrollments e
    inner join memberships m on m.id = e.membership_id and m.tenant_id = e.tenant_id
    left join auth_principals ap on ap.id = m.auth_principal_id
    left join member_profiles mp
      on mp.membership_id = e.membership_id and mp.tenant_id = e.tenant_id
    left join member_notification_preferences np
      on np.membership_id = e.membership_id
     and np.tenant_id = e.tenant_id
     and np.category_key = ${LIVE_CLASS_REMINDER_CATEGORY}
    where e.course_id = ${courseId}::uuid
      and e.status = 'active'
      and (e.expires_at is null or e.expires_at > now())
      and m.status = 'ACTIVE'
      and coalesce(np.enabled, true)
  `;
  return rows.map((row) => ({
    membershipId: row.membership_id,
    email: row.email,
    name: row.display_name,
    emailOn: row.email_on,
    inAppOn: row.in_app_on,
  }));
}

function lessonPath(courseId: string, lessonId: string): string {
  return `/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}`;
}

/** The notice in the learner's inbox. */
export function buildLiveClassReminderNotice(args: {
  lessonTitle: string;
  courseTitle: string;
  live: StoredLiveClass;
  now: Date;
}): { title: string; body: string } {
  const start = new Date(args.live.startsAt ?? args.now.toISOString());
  const minutes = Math.max(0, Math.round((start.getTime() - args.now.getTime()) / 60_000));
  const when = formatEventWhen(start, liveClassEnd(args.live), args.live.timeZone);
  return {
    title: `Live class ${describeTimeUntil(minutes)}: ${shortLessonTitle(args.lessonTitle)}`,
    body: `${args.courseTitle}: ${shortLessonTitle(args.lessonTitle)}, ${when}. Open the lesson to join when it starts.`,
  };
}

const DEFAULT_ACADEMY_NAME = "Your academy";

/** The reminder email. */
export function buildLiveClassReminderEmail(args: {
  academyName: string | null;
  recipientName: string | null;
  lessonTitle: string;
  courseTitle: string;
  live: StoredLiveClass;
  lessonUrl: string | null;
  now: Date;
}): { subject: string; html: string } {
  const academy = args.academyName?.trim() || DEFAULT_ACADEMY_NAME;
  const start = new Date(args.live.startsAt ?? args.now.toISOString());
  const minutes = Math.max(0, Math.round((start.getTime() - args.now.getTime()) / 60_000));
  const soon = describeTimeUntil(minutes);
  const when = formatEventWhen(start, liveClassEnd(args.live), args.live.timeZone);
  const subject = `Live class ${soon}: ${shortLessonTitle(args.lessonTitle)}`;
  const greeting = args.recipientName?.trim() ? `Hi ${args.recipientName.trim()},` : "Hi,";
  const platform = args.live.provider ? LIVE_CLASS_PROVIDER_LABELS[args.live.provider] : null;

  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 16px 6px 0;font-size:14px;color:#64748b;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:6px 0;font-size:15px;color:#0f172a;">${escapeHtml(value)}</td></tr>`;
  const details = [
    row("Course", args.courseTitle),
    row("When", when),
    platform && args.live.provider !== "custom" ? row("Where", platform) : "",
  ].join("");

  // Join opens on the lesson page 15 minutes before the start; the email links
  // there, and to the meeting itself when the author added it.
  const button = args.lessonUrl
    ? `<a href="${escapeHtml(args.lessonUrl)}" style="display:inline-block;margin-top:24px;background:#0f172a;color:#ffffff;font-size:15px;font-weight:700;line-height:48px;padding:0 28px;border-radius:10px;text-decoration:none;">Open the class</a>`
    : "";
  const meeting = args.live.meetingUrl
    ? `<p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#64748b;">Meeting link: <a href="${escapeHtml(args.live.meetingUrl)}" style="color:#334155;">${escapeHtml(args.live.meetingUrl)}</a></p>`
    : "";
  const instructions = args.live.instructions
    ? `<p style="margin:16px 0 0;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(args.live.instructions)}</p>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:40px 16px;background:#f1f5f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;">
    <tr><td style="background:#0f172a;padding:28px 40px;color:#ffffff;font-size:20px;font-weight:700;">${escapeHtml(academy)}</td></tr>
    <tr><td style="padding:36px 40px;">
      <p style="margin:0 0 12px;font-size:16px;color:#334155;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#334155;">Your live class starts ${escapeHtml(soon)}.</p>
      <h1 style="margin:0 0 12px;font-size:24px;line-height:1.3;color:#0f172a;">${escapeHtml(args.lessonTitle)}</h1>
      <table role="presentation" cellpadding="0" cellspacing="0">${details}</table>
      ${instructions}
      ${button}
      ${meeting}
    </td></tr>
  </table>
</body>
</html>`;
  return { subject, html };
}

async function siteUrlFor(tx: TenantTx, tenantId: string): Promise<string | null> {
  try {
    return await resolveTenantPublicSiteUrl(tx, tenantId);
  } catch {
    return null;
  }
}

async function sendReminder(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  args: {
    lesson: ClassLesson;
    reminder: LiveClassReminderKey;
    recipients: Recipient[];
    now: Date;
  },
): Promise<number> {
  const { lesson, reminder } = args;
  const actionPath = lessonPath(lesson.courseId, lesson.lessonId);
  const notice = buildLiveClassReminderNotice({
    lessonTitle: lesson.lessonTitle,
    courseTitle: lesson.courseTitle,
    live: lesson.live,
    now: args.now,
  });
  const wantsEmail = args.recipients.some((recipient) => recipient.emailOn && recipient.email);
  const [branding, channel, siteUrl] = wantsEmail
    ? await Promise.all([
        getTenantBranding(tx),
        readTenantEmailChannel(tx, "transactionalEmail"),
        siteUrlFor(tx, ctx.tenantId),
      ])
    : [null, null, null];
  const academyName = branding ? (branding.public_name ?? branding.display_name) : null;
  const lessonUrl = siteUrl ? `${siteUrl.replace(/\/$/, "")}${actionPath}` : null;
  // Keyed by the start time too: a class moved to another day gets its reminders again.
  const occurrence = `${lesson.lessonId}:${lesson.live.startsAt ?? ""}:${reminder}`;

  let sent = 0;
  for (const recipient of args.recipients) {
    if (recipient.inAppOn) {
      const idempotencyKey = `live_class.reminder:${occurrence}:${recipient.membershipId}`;
      const existing = await notificationRepository.findDispatchByIdempotencyKey(tx, {
        tenantId: ctx.tenantId,
        idempotencyKey,
      });
      if (!existing) {
        await notificationRepository.insertDispatch(tx, {
          tenantId: ctx.tenantId,
          membershipId: recipient.membershipId,
          channel: "in_app",
          templateKey: LIVE_CLASS_REMINDER_TEMPLATE_KEY,
          destination: null,
          idempotencyKey,
          status: "SENT",
          payloadJson: buildSafeInboxPayload({ ...notice, actionPath }),
          sentAt: args.now,
        });
        sent += 1;
      }
    }
    if (recipient.emailOn && recipient.email && channel) {
      const email = buildLiveClassReminderEmail({
        academyName,
        recipientName: recipient.name,
        lessonTitle: lesson.lessonTitle,
        courseTitle: lesson.courseTitle,
        live: lesson.live,
        lessonUrl,
        now: args.now,
      });
      const idempotencyKey = `live_class.email:${occurrence}:${recipient.membershipId}`;
      await outbox.publish(tx, {
        ctx: { tenantId: ctx.tenantId, actorMembershipId: null, requestId: ctx.requestId },
        eventType: LIVE_CLASS_EMAIL_REQUESTED_EVENT,
        aggregateType: "lesson",
        aggregateId: lesson.lessonId,
        idempotencyKey,
        payload: liveClassEmailPayloadSchema.parse({
          lessonId: lesson.lessonId,
          membershipId: recipient.membershipId,
          reminder,
          idempotencyKey,
          to: recipient.email,
          subject: email.subject,
          body: email.html,
          fromName: channel.fromName,
          fromEmail: channel.fromEmail,
          replyToEmail: channel.replyToEmail,
        }),
      });
    }
  }
  return sent;
}

/**
 * Moves lesson classes along (scheduled, live, ended) and queues the reminders
 * now due for one academy. Returns how many reminders were queued (one per
 * class and reminder, whatever the number of learners).
 */
export async function queueDueLiveClassReminders(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  limit = 25,
  now: Date = new Date(),
): Promise<number> {
  await lessonLiveSessionsRepository.advanceStatuses(tx);
  const sessions = await lessonLiveSessionsRepository.lockUpcoming(tx, limit);
  let queued = 0;
  for (const session of sessions) {
    if (!session.scheduled_at) continue;
    const startsAt = session.scheduled_at.toISOString();
    const sentFor =
      session.metadata.remindersSent.for === startsAt ? session.metadata.remindersSent.keys : [];
    const due = dueLiveClassReminder({
      startsAt: session.scheduled_at,
      reminders: session.metadata.reminders,
      sent: sentFor,
      now,
    });
    if (due.markSent.length === 0) continue;

    if (due.send) {
      const lesson = await findVisibleClassLesson(tx, session.metadata.lessonId);
      // A hidden or deleted lesson gets no reminder; one that moves since the
      // row was written is picked up from its new time.
      if (lesson && lesson.live.startsAt === startsAt) {
        const recipients = await listRecipients(tx, lesson.courseId);
        await sendReminder(tx, ctx, { lesson, reminder: due.send, recipients, now });
        queued += 1;
      }
    }
    await lessonLiveSessionsRepository.markRemindersSent(tx, session.id, {
      for: startsAt,
      keys: [...new Set([...sentFor, ...due.markSent])],
    });
  }
  return queued;
}

export const handleLiveClassEmailOutboxEvent: OutboxHandler["handle"] = async (event) => {
  if (event.eventType !== LIVE_CLASS_EMAIL_REQUESTED_EVENT) return;
  if (!event.tenantId) {
    throw new OutboxDeliveryError("permanent", "LIVE_CLASS_EMAIL_TENANT_REQUIRED");
  }
  const payload = liveClassEmailPayloadSchema.parse(event.payload);

  const provider = getEmailProvider();
  if (!provider.isConfigured()) {
    throw new OutboxDeliveryError("permanent", "EMAIL_PROVIDER_NOT_CONFIGURED");
  }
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
    throw new OutboxDeliveryError("reconciliation_required", "LIVE_CLASS_EMAIL_ACCEPTANCE_UNKNOWN");
  }
};

export const liveClassEmailOutboxHandlers: OutboxHandler[] = [
  {
    destinationKey: LIVE_CLASS_EMAIL_DESTINATION,
    // At most once: a crash mid-send must not email the learner twice.
    retryOnCrash: false,
    handle: handleLiveClassEmailOutboxEvent,
  },
];
