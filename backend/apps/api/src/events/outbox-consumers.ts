import { WHATSAPP_NOTICE_REQUESTED_EVENT } from "../server/whatsapp/whatsapp-notices.events";
import { whatsappNoticeOutboxHandlers } from "../server/whatsapp/whatsapp-notices.worker";
import type { OutboxHandler } from "@atlas/events/services/outbox-worker.service";
import { MARKETING_WORKFLOW_EMAIL_REQUESTED_EVENT } from "../server/marketing-workflows/marketing-workflow-email.events";
import { marketingWorkflowEmailOutboxHandlers } from "../server/marketing-workflows/marketing-workflow-email.worker";
import {
  MARKETING_EVENT_EMAIL_REQUESTED_EVENT,
  marketingEventEmailOutboxHandlers,
} from "../server/marketing-events/marketing-event-email";
import {
  LIVE_CLASS_EMAIL_REQUESTED_EVENT,
  liveClassEmailOutboxHandlers,
} from "../server/lessons/live-class-reminders";
import {
  BATCH_SEAT_EMAIL_REQUESTED_EVENT,
  batchSeatEmailOutboxHandlers,
} from "../server/batch-seats/batch-seat-email";
import { withPostHogProductHandlers } from "@atlas/observability/posthog/outbox-mapper";
import {
  LEARNER_NOTIFICATION_SOURCE_EVENTS,
  learnerNotificationOutboxHandlers,
} from "../server/notifications/learner-notification.worker";

import {
  COMPETENCY_WORKER_DESTINATION,
  competencyOutboxHandlers,
  handleCompetencyOutboxEvent,
} from "../server/competency/competency.worker";

import {
  GAMIFICATION_WORKER_DESTINATION,
  gamificationOutboxHandlers,
  handleGamificationOutboxEvent,
} from "../server/gamification/gamification.worker";

import {
  READINESS_WORKER_DESTINATION,
  createReadinessOutboxConsumers,
  handleReadinessOutboxEvent,
} from "../server/readiness/readiness.worker";

import {
  CERTIFICATE_WORKER_DESTINATION,
  certificateOutboxHandlers,
  handleCertificateOutboxEvent,
} from "../server/certificates/certificate.worker";

import {
  COURSE_CERTIFICATE_SOURCE_EVENTS,
  courseCertificateOutboxHandlers,
} from "../server/certificates/course-certificate.worker";

import {
  CERTIFICATE_ISSUED_EVENT,
  CERTIFICATE_REVOKED_EVENT,
} from "../server/certificates/certificate.events";

import {
  NOTIFICATION_QUEUED_EVENT,
  NOTIFICATION_SOURCE_EVENT_KEYS,
} from "../server/notifications/notification.events";
import {
  notificationQueuedOutboxHandlers,
  notificationSourceOutboxHandlers,
  handleNotificationQueuedOutboxEvent,
  handleNotificationSourceOutboxEvent,
} from "../server/notifications/notification.worker";

import { ASSESSMENT_MARKS_CHANGED_EVENT } from "../server/grading/attempt-marks";

import {
  AUTOMATION_WORKER_DESTINATION,
  automationOutboxHandlers,
  handleAutomationOutboxEvent,
} from "../server/automation/automation.worker";

import { AUTOMATION_TRIGGER_EVENT_TYPES } from "../server/automation/automation.registry";

import "../server/search/search-source-adapters";

import {
  SEARCH_OUTBOX_EVENTS,
  SEARCH_WORKER_DESTINATION,
  handleSearchOutboxEvent,
  searchOutboxHandlers,
} from "@atlas/domain/search/search.worker";

import "../server/analytics/analytics-source-adapters";

import {
  ANALYTICS_WORKER_DESTINATION,
  analyticsOutboxHandlers,
  handleAnalyticsOutboxEvent,
} from "@atlas/domain/analytics/analytics.worker";

import { ANALYTICS_SOURCE_EVENTS } from "../server/analytics/analytics-source-adapters";

import {
  MARKETING_WORKFLOW_SOURCE_EVENTS,
  MARKETING_WORKFLOW_WORKER_DESTINATION,
  handleMarketingWorkflowWorkerEvent,
  marketingWorkflowOutboxHandlers,
} from "../server/marketing-workflows/marketing-workflow.worker";

export { COMPETENCY_WORKER_DESTINATION, handleCompetencyOutboxEvent };

export { GAMIFICATION_WORKER_DESTINATION, handleGamificationOutboxEvent };

export { READINESS_WORKER_DESTINATION, handleReadinessOutboxEvent, createReadinessOutboxConsumers };

export { CERTIFICATE_WORKER_DESTINATION, handleCertificateOutboxEvent, certificateOutboxHandlers };

export {
  handleNotificationSourceOutboxEvent,
  handleNotificationQueuedOutboxEvent,
  notificationSourceOutboxHandlers,
  notificationQueuedOutboxHandlers,
};

export { AUTOMATION_WORKER_DESTINATION, handleAutomationOutboxEvent, automationOutboxHandlers };

export {
  SEARCH_WORKER_DESTINATION,
  handleSearchOutboxEvent,
  searchOutboxHandlers,
  SEARCH_OUTBOX_EVENTS,
};

export { ANALYTICS_WORKER_DESTINATION, handleAnalyticsOutboxEvent, analyticsOutboxHandlers };

export {
  MARKETING_WORKFLOW_WORKER_DESTINATION,
  handleMarketingWorkflowWorkerEvent,
  marketingWorkflowOutboxHandlers,
  MARKETING_WORKFLOW_SOURCE_EVENTS,
};

import {
  DATA_RIGHTS_OUTBOX_EVENTS,
  DATA_EXPORT_WORKER_DESTINATION,
  handleDataRightsOutboxEvent,
  dataRightsOutboxHandlers,
} from "@atlas/domain/data-rights/data-rights.worker";

export {
  DATA_EXPORT_WORKER_DESTINATION,
  handleDataRightsOutboxEvent,
  dataRightsOutboxHandlers,
  DATA_RIGHTS_OUTBOX_EVENTS,
};

import {
  REPORTS_OUTBOX_EVENTS,
  REPORT_GENERATE_WORKER_DESTINATION,
  handleReportsOutboxEvent,
  reportsOutboxHandlers,
} from "@atlas/domain/reports/reports.worker";
import {
  MARKETING_WEBHOOK_DISPATCH_EVENT,
  marketingWebhookOutboxHandlers,
} from "../server/marketing-integrations/marketing-integrations.worker";
import {
  REPORT_DELIVERY_WORKER_DESTINATION,
  REPORT_RUN_SUCCEEDED_EVENT,
  handleReportDeliveryOutboxEvent,
  reportDeliveryOutboxHandlers,
} from "../server/reports/report-delivery.service";

export {
  REPORT_GENERATE_WORKER_DESTINATION,
  handleReportsOutboxEvent,
  reportsOutboxHandlers,
  REPORTS_OUTBOX_EVENTS,
  REPORT_DELIVERY_WORKER_DESTINATION,
  REPORT_RUN_SUCCEEDED_EVENT,
  handleReportDeliveryOutboxEvent,
  reportDeliveryOutboxHandlers,
};

const CERTIFICATE_OUTBOX_EVENTS = [CERTIFICATE_ISSUED_EVENT, CERTIFICATE_REVOKED_EVENT] as const;

const GAMIFICATION_SOURCE_EVENTS = [
  "lesson.completed",

  "path.step_completed",

  "assessment.submitted",

  "assessment.graded",

  "practice.session_completed",

  "diagnostic.completed",
] as const;

function appendHandlers(
  map: Record<string, OutboxHandler[]>,

  eventType: string,

  handlers: OutboxHandler[],
) {
  map[eventType] = [...(map[eventType] ?? []), ...handlers];
}

export function createCompetencyOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  appendHandlers(map, "assessment.submitted", competencyOutboxHandlers);

  appendHandlers(map, "assessment.graded", competencyOutboxHandlers);

  appendHandlers(map, ASSESSMENT_MARKS_CHANGED_EVENT, competencyOutboxHandlers);

  appendHandlers(map, "practice.session_completed", competencyOutboxHandlers);

  return map;
}

export function createGamificationOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of GAMIFICATION_SOURCE_EVENTS) {
    appendHandlers(map, eventType, gamificationOutboxHandlers);
  }

  return map;
}

export function createCertificateOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of CERTIFICATE_OUTBOX_EVENTS) {
    appendHandlers(map, eventType, certificateOutboxHandlers);
  }

  for (const eventType of COURSE_CERTIFICATE_SOURCE_EVENTS) {
    appendHandlers(map, eventType, courseCertificateOutboxHandlers);
  }

  return map;
}

export function createNotificationOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of NOTIFICATION_SOURCE_EVENT_KEYS) {
    appendHandlers(map, eventType, notificationSourceOutboxHandlers);
  }

  appendHandlers(map, NOTIFICATION_QUEUED_EVENT, notificationQueuedOutboxHandlers);

  // Learner notices: enrolled, work marked (S3.7).
  for (const eventType of LEARNER_NOTIFICATION_SOURCE_EVENTS) {
    appendHandlers(map, eventType, learnerNotificationOutboxHandlers);
  }

  return map;
}

export function createAutomationOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of AUTOMATION_TRIGGER_EVENT_TYPES) {
    appendHandlers(map, eventType, automationOutboxHandlers);
  }

  return map;
}

export function createSearchOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of SEARCH_OUTBOX_EVENTS) {
    appendHandlers(map, eventType, searchOutboxHandlers);
  }

  return map;
}

export function createAnalyticsOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of ANALYTICS_SOURCE_EVENTS) {
    appendHandlers(map, eventType, analyticsOutboxHandlers);
  }

  return map;
}

export function createDataRightsOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of DATA_RIGHTS_OUTBOX_EVENTS) {
    appendHandlers(map, eventType, dataRightsOutboxHandlers);
  }

  return map;
}

export function createReportsOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of REPORTS_OUTBOX_EVENTS) {
    appendHandlers(map, eventType, reportsOutboxHandlers);
  }

  appendHandlers(map, REPORT_RUN_SUCCEEDED_EVENT, reportDeliveryOutboxHandlers);

  return map;
}

export function createMarketingWorkflowOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const eventType of MARKETING_WORKFLOW_SOURCE_EVENTS) {
    appendHandlers(map, eventType, marketingWorkflowOutboxHandlers);
  }

  // Tenant webhook fan-out. Registered here rather than as an eleventh consumer
  // group because this factory is already folded into the engagement consumers,
  // which the competency processor runs.
  appendHandlers(map, MARKETING_WEBHOOK_DISPATCH_EVENT, marketingWebhookOutboxHandlers);
  appendHandlers(
    map,
    MARKETING_WORKFLOW_EMAIL_REQUESTED_EVENT,
    marketingWorkflowEmailOutboxHandlers,
  );
  // Event registration confirmations and reminders (QA review 2 H29).
  appendHandlers(map, MARKETING_EVENT_EMAIL_REQUESTED_EVENT, marketingEventEmailOutboxHandlers);
  // Live class reminder emails (S3.6).
  appendHandlers(map, LIVE_CLASS_EMAIL_REQUESTED_EVENT, liveClassEmailOutboxHandlers);
  // Seat decisions for applicants who have no account (competitor plan #19).
  appendHandlers(map, BATCH_SEAT_EMAIL_REQUESTED_EVENT, batchSeatEmailOutboxHandlers);
  // Learner notices by WhatsApp, for learners who agreed (competitor plan #16, #18).
  appendHandlers(map, WHATSAPP_NOTICE_REQUESTED_EVENT, whatsappNoticeOutboxHandlers);

  return map;
}

export function createEngagementOutboxConsumers(): Record<string, OutboxHandler[]> {
  const map: Record<string, OutboxHandler[]> = {};

  for (const [eventType, handlers] of Object.entries(createCompetencyOutboxConsumers())) {
    appendHandlers(map, eventType, handlers);
  }

  for (const [eventType, handlers] of Object.entries(createGamificationOutboxConsumers())) {
    appendHandlers(map, eventType, handlers);
  }

  for (const [eventType, handlers] of Object.entries(createAutomationOutboxConsumers())) {
    appendHandlers(map, eventType, handlers);
  }

  for (const eventType of COURSE_CERTIFICATE_SOURCE_EVENTS) {
    appendHandlers(map, eventType, courseCertificateOutboxHandlers);
  }

  for (const [eventType, handlers] of Object.entries(createMarketingWorkflowOutboxConsumers())) {
    appendHandlers(map, eventType, handlers);
  }

  return withPostHogProductHandlers(map);
}
