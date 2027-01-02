export const NOTIFICATION_QUEUED_EVENT = "notification.queued" as const;

import { SECURITY_NOTIFICATION_EVENT_KEYS } from "./security-notification.events";

export const NOTIFICATION_SOURCE_EVENT_KEYS = [
  "certificate.issued",
  "certificate.revoked",
  ...SECURITY_NOTIFICATION_EVENT_KEYS,
] as const;

export type NotificationSourceEventKey = (typeof NOTIFICATION_SOURCE_EVENT_KEYS)[number];

/**
 * Learner notifications sent by email (S3.7). They are not outbox event types:
 * they're raised from `learning.enrollment.created`, `assessment.graded` and
 * lessons going live, and each has a System emails entry the academy can
 * edit or switch off.
 */
export const LEARNER_EMAIL_NOTIFICATION_KEYS = [
  "learning.enrolled",
  "learning.lesson_added",
  "learning.work_graded",
  "learning.reward_coupon",
  "learning.batch_seat",
  "learning.result_reviewed",
] as const;

export type LearnerEmailNotificationKey = (typeof LEARNER_EMAIL_NOTIFICATION_KEYS)[number];

/** Every key a notification template (and so a System email) can have. */
export const NOTIFICATION_TEMPLATE_KEYS = [
  ...NOTIFICATION_SOURCE_EVENT_KEYS,
  ...LEARNER_EMAIL_NOTIFICATION_KEYS,
] as const;

export type NotificationTemplateKey = (typeof NOTIFICATION_TEMPLATE_KEYS)[number];

export {
  certificateIssuedOutboxPayloadSchema,
  certificateRevokedOutboxPayloadSchema,
} from "../certificates/certificate.dto";
