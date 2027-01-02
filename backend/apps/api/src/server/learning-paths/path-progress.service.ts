import type { TenantTx } from "@atlas/db";
import { outbox } from "@atlas/events";
import { courseCertificateIssuanceRepository } from "../certificates/course-certificate-issuance.repository";
import {
  maybeIssueLearningPathCertificate,
  type PathCertificateOutcome,
} from "../certificates/learning-path-certificate-issuance.service";
import {
  buildStepsWithGates,
  findCompositeReadinessBand,
  findCompetencyBandRank,
  findPassedAssessmentAttempt,
  isPathEnrollmentCompleted,
  listCompletedPathEnrollments,
  listOpenPathEnrollments,
  listPathStepGates,
  markPathEnrollmentCompleted,
  listPathStepProgress,
  listPathSteps,
  mapGateType,
  mapStepType,
  upsertPathStepProgress,
} from "./learning-path.repository";
import {
  compareBandKeys,
  deriveProgressStatus,
  evaluateGateState,
  isTimeGateSatisfied,
  readAssessmentIdFromGateConfig,
  readCompetencyBandConfig,
  readTimeBasedGateConfig,
  stepHref,
  stepLockedFromGates,
} from "./path-gate.service";
import type { PathProgressDto } from "./learning-path.types";

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
};

type StepBundle = {
  id: string;
  stepType: ReturnType<typeof mapStepType>;
  refId: string | null;
  title: string;
  position: number;
  gates: Array<{
    id: string;
    gateType: ReturnType<typeof mapGateType>;
    config: Record<string, unknown>;
  }>;
};

/**
 * Whether the learner has done what a step asks, from their own work: a
 * course finished (every published lesson), a test passed, a path finished.
 * Without this a path unlocked steps but never marked one done.
 */
async function stepDoneByLearner(
  tx: TenantTx,
  ctx: ServiceCtx,
  step: { stepType: StepBundle["stepType"]; refId: string | null },
): Promise<boolean> {
  if (!step.refId) return false;
  if (step.stepType === "course") {
    const percent = await courseCertificateIssuanceRepository.getCourseCompletionPercent({
      tx,
      tenantId: ctx.tenantId,
      courseId: step.refId,
      membershipId: ctx.actorMembershipId,
    });
    return percent >= 100;
  }
  if (step.stepType === "assessment") {
    return findPassedAssessmentAttempt({
      tx,
      membershipId: ctx.actorMembershipId,
      assessmentId: step.refId,
    });
  }
  return isPathEnrollmentCompleted({ tx, pathId: step.refId, membershipId: ctx.actorMembershipId });
}

export async function buildPathProgress(
  tx: TenantTx,
  ctx: ServiceCtx,
  pathId: string,
  enrolled: boolean,
  enrollmentId: string | null,
  enrolledAt: Date | null = null,
): Promise<PathProgressDto> {
  const stepsRaw = await listPathSteps({ tx, pathId });
  const stepIds = stepsRaw.map((step) => step.id);
  const gatesRaw = await listPathStepGates({ tx, stepIds });
  const bundled = buildStepsWithGates(stepsRaw, gatesRaw);

  const steps: StepBundle[] = bundled.map((step) => ({
    id: step.id,
    stepType: mapStepType(step.step_type),
    refId: step.ref_id,
    title: step.title,
    position: step.position,
    gates: step.gates.map((gate) => ({
      id: gate.id,
      gateType: mapGateType(gate.gate_type),
      config: gate.config_json,
    })),
  }));

  const progressRows = enrolled
    ? await listPathStepProgress({
        tx,
        membershipId: ctx.actorMembershipId,
        stepIds,
      })
    : [];

  const progressByStep = new Map(progressRows.map((row) => [row.path_step_id, row]));
  const completedStepIds = new Set(
    progressRows.filter((row) => row.status === "completed").map((row) => row.path_step_id),
  );

  const progressSteps: PathProgressDto["steps"] = [];
  let completedStepCount = 0;
  let currentStepId: string | null = null;

  for (const step of steps) {
    const previousStep = steps.find((candidate) => candidate.position === step.position - 1);
    const previousStepCompleted = previousStep ? completedStepIds.has(previousStep.id) : true;
    const allPreviousStepsCompleted = steps
      .filter((candidate) => candidate.position < step.position)
      .every((candidate) => completedStepIds.has(candidate.id));

    const gateStates = await Promise.all(
      step.gates.map(async (gate) => {
        const assessmentId = readAssessmentIdFromGateConfig(gate.config, step.refId);
        const bandConfig = readCompetencyBandConfig(gate.config);

        let assessmentPassed = false;
        if (gate.gateType === "assessment_passed" && assessmentId) {
          assessmentPassed = await findPassedAssessmentAttempt({
            tx,
            membershipId: ctx.actorMembershipId,
            assessmentId,
          });
        }

        let competencyBandSatisfied = false;
        if (gate.gateType === "competency_band" && bandConfig.bandKey) {
          const currentBandKey = await findCompositeReadinessBand({
            tx,
            membershipId: ctx.actorMembershipId,
            scoringProfileId: bandConfig.scoringProfileId,
            compositeKey: bandConfig.compositeKey,
          });
          const currentRank = currentBandKey
            ? await findCompetencyBandRank({
                tx,
                bandKey: currentBandKey,
                scoringProfileId: bandConfig.scoringProfileId,
              })
            : null;
          const requiredRank = await findCompetencyBandRank({
            tx,
            bandKey: bandConfig.bandKey,
            scoringProfileId: bandConfig.scoringProfileId,
          });

          competencyBandSatisfied = compareBandKeys({
            currentBandKey,
            requiredBandKey: bandConfig.bandKey,
            currentRank,
            requiredRank,
          });
        }

        const existingProgress = progressByStep.get(step.id);
        const manualApproved =
          gate.gateType === "manual" && existingProgress?.status === "completed";

        let timeGateSatisfied = false;
        if (gate.gateType === "time_based") {
          const timeConfig = readTimeBasedGateConfig(gate.config);
          timeGateSatisfied = isTimeGateSatisfied({
            availableFrom: timeConfig.availableFrom,
            daysSinceEnroll: timeConfig.daysSinceEnroll,
            enrolledAt,
            now: new Date(),
          });
        }

        const state = evaluateGateState(gate.gateType, {
          membershipId: ctx.actorMembershipId,
          stepId: step.id,
          stepPosition: step.position,
          stepRefId: step.refId,
          previousStepCompleted,
          allPreviousStepsCompleted,
          assessmentPassed,
          competencyBandSatisfied,
          manualApproved,
          timeGateSatisfied,
        });

        return { gate, state };
      }),
    );

    const locked = !enrolled || stepLockedFromGates(gateStates.map((item) => item.state));
    const stored = progressByStep.get(step.id);
    const completed =
      stored?.status === "completed" ||
      completedStepIds.has(step.id) ||
      (enrolled && !locked && (await stepDoneByLearner(tx, ctx, step)));
    if (completed) completedStepIds.add(step.id);
    const inProgress = stored?.status === "in_progress";

    const progressStatus = deriveProgressStatus({ locked, completed, inProgress });

    if (completed) {
      completedStepCount += 1;
    } else if (!locked && currentStepId == null) {
      currentStepId = step.id;
    }

    if (enrolled && !locked && !completed && progressStatus === "unlocked") {
      const prior = progressByStep.get(step.id);
      if (!prior || prior.status === "locked") {
        await upsertPathStepProgress({
          tx,
          tenantId: ctx.tenantId,
          stepId: step.id,
          membershipId: ctx.actorMembershipId,
          status: "unlocked",
        });
      }
    }

    if (enrolled && completed && stored?.status !== "completed") {
      await upsertPathStepProgress({
        tx,
        tenantId: ctx.tenantId,
        stepId: step.id,
        membershipId: ctx.actorMembershipId,
        status: "completed",
        completedAt: new Date(),
      });

      await outbox.publish(tx, {
        ctx: {
          tenantId: ctx.tenantId,
          actorMembershipId: ctx.actorMembershipId,
          requestId: ctx.requestId,
        },
        eventType: "path.step_completed",
        aggregateType: "learning_path",
        aggregateId: pathId,
        payload: {
          pathId,
          stepId: step.id,
          membershipId: ctx.actorMembershipId,
          completedAt: new Date().toISOString(),
        },
        idempotencyKey: `${ctx.requestId}:path.step_completed:${pathId}:${step.id}`,
      });
    }

    progressSteps.push({
      stepId: step.id,
      position: step.position,
      title: step.title,
      stepType: step.stepType,
      refId: step.refId,
      progressStatus,
      locked,
      gates: gateStates.map(({ gate, state }) => ({
        id: gate.id,
        gateType: gate.gateType,
        state,
        config: gate.config,
      })),
      href: locked ? null : stepHref(step.stepType, step.refId),
    });
  }

  const nextAction = !enrolled
    ? { type: "enroll" as const, stepId: null, label: "Enroll to begin" }
    : completedStepCount === steps.length
      ? { type: "complete" as const, stepId: null, label: "Path complete" }
      : currentStepId
        ? {
            type: progressSteps.find((step) => step.stepId === currentStepId)?.locked
              ? ("wait_for_gate" as const)
              : ("continue" as const),
            stepId: currentStepId,
            label: progressSteps.find((step) => step.stepId === currentStepId)?.locked
              ? "Complete gate requirements"
              : "Continue next step",
          }
        : { type: "wait_for_gate" as const, stepId: null, label: "Complete gate requirements" };

  // The whole path done: record it once, then give the path's certificate
  // (competitor plan #14) if it has one.
  if (enrolled && enrollmentId && steps.length > 0 && completedStepCount === steps.length) {
    const firstFinish = await markPathEnrollmentCompleted({ tx, enrollmentId });
    if (firstFinish) {
      await maybeIssueLearningPathCertificate(tx, ctx, {
        pathId,
        membershipId: ctx.actorMembershipId,
      });
    }
  }

  return {
    pathId,
    enrolled,
    enrollmentId,
    enrolledAt: enrolledAt ? enrolledAt.toISOString() : null,
    completedStepCount,
    totalStepCount: steps.length,
    currentStepId,
    nextAction,
    steps: progressSteps,
  };
}

/**
 * Brings a learner's open paths up to date after they finish a lesson or a
 * test, so a step is marked done (and a finished path certified) without
 * waiting for them to open the path.
 */
export async function syncLearnerPathProgress(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  membershipId: string,
): Promise<number> {
  const enrollments = await listOpenPathEnrollments({ tx, membershipId });
  const learnerCtx = { ...ctx, actorMembershipId: membershipId };
  for (const enrollment of enrollments) {
    await buildPathProgress(
      tx,
      learnerCtx,
      enrollment.path_id,
      true,
      enrollment.id,
      enrollment.enrolled_at,
    );
  }
  return enrollments.length;
}

/** Path certificates a learner earned before they had a name on their account. */
export async function issueHeldPathCertificates(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  membershipId: string,
): Promise<PathCertificateOutcome[]> {
  const completed = await listCompletedPathEnrollments({ tx, membershipId });
  const outcomes: PathCertificateOutcome[] = [];
  for (const row of completed) {
    outcomes.push(
      await maybeIssueLearningPathCertificate(tx, ctx, { pathId: row.path_id, membershipId }),
    );
  }
  return outcomes;
}
