import { z } from "zod";
import { withTenantTx } from "@atlas/db";
import {
  gamificationAssessmentGradedPayloadSchema,
  gamificationAssessmentSubmittedPayloadSchema,
  lessonCompletedPayloadSchema,
} from "../gamification/gamification-event.schemas";
import {
  handleCourseCertificateSourceEvent,
  issueHeldCourseCertificates,
} from "./course-certificate-issuance.service";
import { isCertificateFeatureEnabled } from "./certificate-feature-flags";
import {
  issueHeldPathCertificates,
  syncLearnerPathProgress,
} from "../learning-paths/path-progress.service";
import { processCertificateOutboxBatch } from "./certificate-worker-router";
import { isDeployedRuntime } from "@atlas/core/config/runtime-environment";

export const COURSE_CERTIFICATE_WORKER_DESTINATION = "course.certificates";

const COURSE_CERTIFICATE_SOURCE_EVENTS = [
  "lesson.completed",
  "assessment.submitted",
  "assessment.graded",
  "membership.name_added",
] as const;

const nameAddedPayloadSchema = z.object({ membershipId: z.uuid() });

function learnerOfEvent(eventType: string, payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const value =
    eventType === "assessment.graded" ? record["learnerMembershipId"] : record["membershipId"];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export async function handleCourseCertificateOutboxEvent(event: {
  id: string;
  eventType: string;
  tenantId: string | null;
  payload: unknown;
  requestId: string;
}): Promise<void> {
  if (event.tenantId == null) {
    throw new Error("Course certificate worker requires tenant-scoped events.");
  }
  const tenantId = event.tenantId;

  if (
    event.eventType !== "lesson.completed" &&
    event.eventType !== "assessment.submitted" &&
    event.eventType !== "assessment.graded" &&
    event.eventType !== "membership.name_added"
  ) {
    return;
  }

  // Validate known payload shapes; ignore malformed events quietly after parse throws upstream.
  const nameAdded =
    event.eventType === "membership.name_added"
      ? nameAddedPayloadSchema.parse(event.payload)
      : null;
  if (event.eventType === "lesson.completed") {
    lessonCompletedPayloadSchema.parse(event.payload);
  } else if (event.eventType === "assessment.submitted") {
    gamificationAssessmentSubmittedPayloadSchema.parse(event.payload);
  } else if (event.eventType === "assessment.graded") {
    gamificationAssessmentGradedPayloadSchema.parse(event.payload);
  }

  await withTenantTx(
    {
      tenantId,
      requestId: event.requestId,
      allowAnonymousTenantRead: true,
    },
    async (tx) => {
      if (nameAdded) {
        await issueHeldCourseCertificates(
          tx,
          { tenantId, requestId: event.requestId },
          { membershipId: nameAdded.membershipId, sourceEventId: event.id },
        );
        await issueHeldPathCertificates(
          tx,
          { tenantId, requestId: event.requestId },
          nameAdded.membershipId,
        );
        return;
      }
      await handleCourseCertificateSourceEvent(
        tx,
        { tenantId, requestId: event.requestId },
        {
          id: event.id,
          eventType: event.eventType,
          payload: event.payload,
        },
      );
      // A finished lesson or passed test can finish a learning path step,
      // and so the path and its certificate (competitor plan #14).
      const learner = learnerOfEvent(event.eventType, event.payload);
      if (learner) {
        await syncLearnerPathProgress(tx, { tenantId, requestId: event.requestId }, learner);
      }
    },
  );

  // Drain any certificate.issued events published above (already off-request).
  if (!isDeployedRuntime() && isCertificateFeatureEnabled("pdfWorker")) {
    await processCertificateOutboxBatch({
      tenantId,
      requestId: `${event.requestId}:certificate-pdf`,
      limit: 10,
    }).catch((error: unknown) => {
      console.error("[course.certificates] PDF outbox drain failed", {
        tenantId,
        requestId: event.requestId,
        message: error instanceof Error ? error.message : "unknown",
      });
    });
  }
}

export const courseCertificateOutboxHandlers = [
  {
    destinationKey: COURSE_CERTIFICATE_WORKER_DESTINATION,
    handle: handleCourseCertificateOutboxEvent,
  },
];

export { COURSE_CERTIFICATE_SOURCE_EVENTS };
