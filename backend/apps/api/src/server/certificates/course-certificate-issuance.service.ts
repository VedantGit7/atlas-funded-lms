import type { TenantTx } from "@atlas/db";
import { CERTIFICATE_RECIPIENT_NAME_MISSING } from "./certificate.errors";
import { issueCertificate } from "./certificate.service";
import {
  evaluateCourseCertificateEligibility,
  parseCourseCertificateSettings,
} from "./course-certificate-eligibility";
import { courseCertificateIssuanceRepository } from "./course-certificate-issuance.repository";

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
};

const SYSTEM_ACTOR_MEMBERSHIP_ID = "00000000-0000-0000-0000-000000000000";

export type CourseCertificateIssuanceOutcome =
  | { status: "issued"; certificateId: string }
  | { status: "skipped"; reason: string }
  | { status: "already_issued"; certificateId: string };

async function resolveCourseIdFromEvent(args: {
  tx: TenantTx;
  eventType: string;
  payload: Record<string, unknown>;
}): Promise<string | null> {
  if (args.eventType === "lesson.completed" && typeof args.payload["courseId"] === "string") {
    return args.payload["courseId"];
  }

  if (typeof args.payload["courseId"] === "string") {
    return args.payload["courseId"];
  }

  if (args.eventType === "lesson.completed" && typeof args.payload["lessonId"] === "string") {
    return courseCertificateIssuanceRepository.findCourseIdForLesson(
      args.tx,
      args.payload["lessonId"],
    );
  }

  if (
    (args.eventType === "assessment.submitted" || args.eventType === "assessment.graded") &&
    typeof args.payload["assessmentId"] === "string"
  ) {
    return courseCertificateIssuanceRepository.findCourseIdForAssessment(
      args.tx,
      args.payload["assessmentId"],
    );
  }

  return null;
}

function resolveMembershipId(eventType: string, payload: Record<string, unknown>): string | null {
  if (eventType === "assessment.graded") {
    return typeof payload["learnerMembershipId"] === "string"
      ? payload["learnerMembershipId"]
      : null;
  }
  return typeof payload["membershipId"] === "string" ? payload["membershipId"] : null;
}

/**
 * The score a course certificate prints (competitor plan #15): the average of
 * the learner's best score on each certificate test, or null when the course
 * has none or the learner has no score on one of them.
 */
export function certificateTestScore(
  tests: ReadonlyArray<{ lessonId: string }>,
  assessmentIdByLessonId: ReadonlyMap<string, string>,
  attemptsByAssessmentId: ReadonlyMap<string, ReadonlyArray<{ scorePercent: number }>>,
): number | null {
  if (tests.length === 0) return null;
  const bests: number[] = [];
  for (const test of tests) {
    const assessmentId = assessmentIdByLessonId.get(test.lessonId);
    const attempts = assessmentId ? (attemptsByAssessmentId.get(assessmentId) ?? []) : [];
    if (attempts.length === 0) return null;
    bests.push(Math.max(...attempts.map((attempt) => attempt.scorePercent)));
  }
  return Math.round(bests.reduce((sum, value) => sum + value, 0) / bests.length);
}

/**
 * Evaluates studio certificate rules for a learner on a course and issues
 * when eligible. Idempotent per membership + course source.
 */
export async function maybeIssueCourseCertificate(
  tx: TenantTx,
  ctx: ServiceCtx,
  args: {
    courseId: string;
    membershipId: string;
    sourceEventId: string;
  },
): Promise<CourseCertificateIssuanceOutcome> {
  const course = await courseCertificateIssuanceRepository.findCourseContext(tx, args.courseId);
  if (!course) {
    return { status: "skipped", reason: "COURSE_NOT_FOUND" };
  }

  const settings = parseCourseCertificateSettings(course.tags);
  if (!settings.enabled) {
    return { status: "skipped", reason: "CERTIFICATES_DISABLED" };
  }

  const existing = await courseCertificateIssuanceRepository.findIssuedCertificateForCourse({
    tx,
    tenantId: ctx.tenantId,
    membershipId: args.membershipId,
    courseId: args.courseId,
  });
  if (existing) {
    return { status: "already_issued", certificateId: existing.id };
  }

  const templateId = await courseCertificateIssuanceRepository.resolveIssueTemplateId(
    tx,
    ctx.tenantId,
    settings.templateId,
  );

  const completionPercent = await courseCertificateIssuanceRepository.getCourseCompletionPercent({
    tx,
    tenantId: ctx.tenantId,
    courseId: args.courseId,
    membershipId: args.membershipId,
  });

  const assessmentIdByLessonId =
    await courseCertificateIssuanceRepository.loadAssessmentIdsForLessons(
      tx,
      settings.certificateTests.map((test) => test.lessonId),
    );

  const assessmentIds = [...new Set([...assessmentIdByLessonId.values()])];
  const attemptsByAssessmentId =
    await courseCertificateIssuanceRepository.loadGradedAttemptsForAssessments({
      tx,
      tenantId: ctx.tenantId,
      membershipId: args.membershipId,
      assessmentIds,
    });

  const eligibility = evaluateCourseCertificateEligibility({
    settings,
    courseStatus: course.status,
    completionPercent,
    attemptsByAssessmentId,
    assessmentIdByLessonId,
    hasTemplate: templateId != null,
  });

  if (!eligibility.eligible) {
    return { status: "skipped", reason: eligibility.reason };
  }

  if (!templateId) {
    return { status: "skipped", reason: "TEMPLATE_MISSING" };
  }

  const score = certificateTestScore(
    settings.certificateTests,
    assessmentIdByLessonId,
    attemptsByAssessmentId,
  );

  try {
    const issued = await issueCertificate(
      tx,
      {
        tenantId: ctx.tenantId,
        actorMembershipId: SYSTEM_ACTOR_MEMBERSHIP_ID,
        requestId: ctx.requestId,
      },
      {
        templateId,
        recipientMembershipId: args.membershipId,
        source: { type: "course", id: args.courseId },
        ...(settings.validityDays != null ? { validityDays: settings.validityDays } : {}),
        ...(score != null ? { score } : {}),
      },
      `course-certificate:${args.courseId}:${args.membershipId}:${args.sourceEventId}`,
    );

    return { status: "issued", certificateId: issued.data.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "ISSUE_FAILED";
    // Held, not lost: saving a name issues it (issueHeldCourseCertificates).
    if (message === CERTIFICATE_RECIPIENT_NAME_MISSING) {
      return { status: "skipped", reason: "RECIPIENT_NAME_MISSING" };
    }
    return { status: "skipped", reason: `ISSUE_FAILED:${message}` };
  }
}

/** Issues the course certificates a learner earned before they had a name. */
export async function issueHeldCourseCertificates(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  args: { membershipId: string; sourceEventId: string },
): Promise<CourseCertificateIssuanceOutcome[]> {
  const courseIds = await courseCertificateIssuanceRepository.listCoursesWithoutCertificate(
    tx,
    ctx.tenantId,
    args.membershipId,
  );
  const outcomes: CourseCertificateIssuanceOutcome[] = [];
  for (const courseId of courseIds) {
    outcomes.push(
      await maybeIssueCourseCertificate(
        tx,
        { ...ctx, actorMembershipId: args.membershipId },
        { courseId, ...args },
      ),
    );
  }
  return outcomes;
}

export async function handleCourseCertificateSourceEvent(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  event: {
    id: string;
    eventType: string;
    payload: unknown;
  },
): Promise<CourseCertificateIssuanceOutcome> {
  if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) {
    return { status: "skipped", reason: "INVALID_PAYLOAD" };
  }

  const payload = event.payload as Record<string, unknown>;
  const membershipId = resolveMembershipId(event.eventType, payload);
  if (!membershipId) {
    return { status: "skipped", reason: "MEMBERSHIP_MISSING" };
  }

  const courseId = await resolveCourseIdFromEvent({
    tx,
    eventType: event.eventType,
    payload,
  });
  if (!courseId) {
    return { status: "skipped", reason: "COURSE_NOT_RESOLVED" };
  }

  return maybeIssueCourseCertificate(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: membershipId,
      requestId: ctx.requestId,
    },
    {
      courseId,
      membershipId,
      sourceEventId: event.id,
    },
  );
}
