import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { outbox } from "@atlas/events";
import { findRolePermissionGrant } from "@atlas/authorization";
import { attemptsRepository } from "../attempts/attempts.repository";
import {
  AssessmentConfigSchema,
  type CreateAssessmentInput,
  type ListAssessmentsQuery,
  type UpdateAssessmentInput,
} from "../assessments/schemas";
import {
  assertAssessmentEditable,
  assertAssessmentPublishable,
  validateAssessmentItemPositions,
  validateUniqueItemIds,
  type AssessmentLifecycleStatus,
} from "./assessment-state-guards";
import {
  assessmentItemConflict,
  assessmentNotFound,
  assessmentNotEditable,
  assessmentPublishConflict,
  assessmentSlugConflict,
  assessmentWorkflowNotConfigured,
} from "./assessments.errors";
import {
  AnsweredAssessmentItemError,
  assessmentsRepository,
  buildAssessmentConfigJson,
  extractAssessmentConfig,
  nextAttemptAllowedAt,
  extraAttemptsGranted,
  preservedAssessmentConfig,
  questionsAskedPerAttempt,
  readCreatedByMembershipId,
  readDescription,
  readItemRequired,
} from "./assessments.repository";
import {
  decodeExplanationJson,
  itemRegistryRepository,
} from "../item-registry/item-registry.repository";

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
};

function pageFrom<T extends { id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;

  return {
    data,
    page: {
      hasMore,
      nextCursor: hasMore ? (data[data.length - 1]?.id ?? null) : null,
    },
  };
}

function mapAssessmentSummary(row: {
  id: string;
  slug: string;
  title: string;
  assessment_type: string;
  status: string;
  config_json: unknown;
  created_at: Date;
  updated_at: Date;
}) {
  const config = extractAssessmentConfig(row.config_json);

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: readDescription(row.config_json),
    assessmentType: row.assessment_type as CreateAssessmentInput["assessmentType"],
    status: row.status as AssessmentLifecycleStatus,
    config: {
      attemptsAllowed: config.attemptsAllowed,
      retakeWaitHours: config.retakeWaitHours,
      timeLimitSeconds: config.timeLimitSeconds ?? null,
      passMarkPercent: config.passMarkPercent,
      shuffleItems: config.shuffleItems,
      shuffleOptions: config.shuffleOptions,
      secureMode: config.secureMode,
      proctoringLevel: config.proctoringLevel,
      l1ProctoringEnabled: config.l1ProctoringEnabled,
      showAnswersPolicy: config.showAnswersPolicy,
      questionsPerAttempt: config.questionsPerAttempt ?? null,
      negativeMarkPercent: config.negativeMarkPercent,
    },
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * Saves a quiz's questions (shared by the Assessments editor and the course's
 * quiz lesson). A question learners have answered can't be taken out.
 */
export async function saveAssessmentItems(
  tx: TenantTx,
  args: {
    tenantId: string;
    assessmentId: string;
    items: Array<{ itemId: string; position: number; points: number; required: boolean }>;
  },
) {
  validateAssessmentItemPositions(args.items.map((item) => item.position));
  validateUniqueItemIds(args.items.map((item) => item.itemId));

  for (const item of args.items) {
    const exists = await assessmentsRepository.itemExistsInTenant(tx, item.itemId);
    if (!exists) {
      throw assessmentItemConflict("One or more items do not exist in this tenant.");
    }
  }

  // Flashcards are for practice games only (owner, 11 Dec 2026): a quiz has
  // nothing to mark them against.
  const flashcards = await assessmentsRepository.countFlashcardItems(
    tx,
    args.items.map((item) => item.itemId),
  );
  if (flashcards > 0) {
    throw assessmentItemConflict(
      "Flashcards are for practice games only and can't go in a quiz. Remove them and try again.",
    );
  }

  try {
    await assessmentsRepository.replaceAssessmentItems(tx, args);
  } catch (error) {
    if (error instanceof AnsweredAssessmentItemError) {
      throw assessmentItemConflict(
        error.itemIds.length === 1
          ? "Learners have already answered one of the questions you removed, so it has to stay. Set its marks to 0 instead."
          : `Learners have already answered ${String(error.itemIds.length)} of the questions you removed, so they have to stay. Set their marks to 0 instead.`,
      );
    }
    throw error;
  }
}

async function isAdminBypass(tx: TenantTx, ctx: ServiceCtx): Promise<boolean> {
  const grant = await findRolePermissionGrant({
    tx,
    tenantId: ctx.tenantId,
    membershipId: ctx.actorMembershipId,
    permissionKey: "assessment.read",
  });

  const roleKeys = grant?.roleKeys ?? [];
  return roleKeys.includes("owner") || roleKeys.includes("admin");
}

async function requireOwnedAssessment(tx: TenantTx, ctx: ServiceCtx, assessmentId: string) {
  const assessment = await assessmentsRepository.findById(tx, assessmentId);

  if (!assessment || assessment.tenant_id !== ctx.tenantId) {
    throw assessmentNotFound();
  }

  const owner = readCreatedByMembershipId(assessment.config_json);
  if (owner !== ctx.actorMembershipId) {
    throw assessmentNotFound();
  }

  return assessment;
}

async function hydrateAssessmentItems(
  tx: TenantTx,
  assessmentId: string,
  includeAnswerKeys: boolean,
) {
  const rows = await assessmentsRepository.listAssessmentItems(tx, assessmentId);
  const loaded = await itemRegistryRepository.loadItemsWithOptions(
    tx,
    rows.map((row) => row.item_id),
  );
  const items = [];

  for (const row of rows) {
    const found = loaded.get(row.item_id);
    if (!found) {
      continue;
    }

    const { item, options } = found;
    const decoded = decodeExplanationJson(item.explanation_json);

    items.push({
      id: row.id,
      itemId: row.item_id,
      position: row.position,
      points: Number(row.points),
      required: readItemRequired(row.config_json),
      itemTypeKey: item.item_type_key,
      contentJson: item.stem_json as Record<string, unknown>,
      ...(includeAnswerKeys
        ? {
            answerKeyJson: decoded.answerKeyJson,
            options: options.map((option) => ({
              id: option.id,
              optionJson: option.option_json as Record<string, unknown>,
              isCorrect: option.is_correct ?? null,
              position: option.position,
            })),
          }
        : {
            options: options.map((option) => ({
              id: option.id,
              optionJson: option.option_json as Record<string, unknown>,
              position: option.position,
            })),
          }),
    });
  }

  return items;
}

/**
 * What learners are assessed against (audit M7): the title and type, the
 * configuration (pass mark, attempts, time limit, proctoring) and which items
 * count for how many points.
 */
async function assessmentSnapshot(
  tx: TenantTx,
  assessment: { title: string; assessment_type: string; status: string; config_json: unknown },
  assessmentId: string,
) {
  const items = await assessmentsRepository.listAssessmentItems(tx, assessmentId);
  return {
    title: assessment.title,
    assessmentType: assessment.assessment_type,
    status: assessment.status,
    description: readDescription(assessment.config_json),
    config: extractAssessmentConfig(assessment.config_json),
    items: items.map((row) => ({
      itemId: row.item_id,
      position: row.position,
      points: Number(row.points),
      required: readItemRequired(row.config_json),
    })),
  };
}

function assessmentAuditActor(ctx: ServiceCtx) {
  return {
    tenantId: ctx.tenantId,
    actorMembershipId: ctx.actorMembershipId,
    platformPrincipalId: null,
    requestId: ctx.requestId,
  };
}

export async function listAssessments(tx: TenantTx, ctx: ServiceCtx, query: ListAssessmentsQuery) {
  const admin = await isAdminBypass(tx, ctx);
  const learnerOnly = !admin;

  const rows = await assessmentsRepository.listAssessments(tx, {
    limit: query.limit,
    ...(query.cursor != null ? { cursor: query.cursor } : {}),
    ...(query.type != null ? { assessmentType: query.type } : {}),
    ...(query.status != null ? { status: query.status } : {}),
    ...(query.q != null ? { q: query.q } : {}),
    ...(admin
      ? {}
      : learnerOnly
        ? { publishedOnly: true }
        : { ownerMembershipId: ctx.actorMembershipId }),
  });

  const paged = pageFrom(rows, query.limit);

  return {
    data: paged.data.map(mapAssessmentSummary),
    page: paged.page,
  };
}

export async function createAssessment(
  tx: TenantTx,
  ctx: ServiceCtx,
  input: CreateAssessmentInput,
) {
  const configJson = buildAssessmentConfigJson({
    createdByMembershipId: ctx.actorMembershipId,
    description: input.description ?? null,
    config: input.config,
  });

  let created;
  try {
    created = await assessmentsRepository.insertAssessment(tx, {
      tenantId: ctx.tenantId,
      title: input.title,
      assessmentType: input.assessmentType,
      configJson,
    });
  } catch {
    throw assessmentSlugConflict();
  }

  await auditWriter.write(tx, assessmentAuditActor(ctx), {
    action: "assessment.created",
    target: { type: "assessment", id: created.id },
    before: null,
    after: await assessmentSnapshot(tx, created, created.id),
    metadata: {},
  });

  return {
    data: {
      ...mapAssessmentSummary(created),
      items: [],
    },
  };
}

export async function getAssessment(
  tx: TenantTx,
  ctx: ServiceCtx,
  assessmentId: string,
  options?: { learnerView?: boolean },
) {
  const assessment = await assessmentsRepository.findById(tx, assessmentId);

  if (!assessment || assessment.tenant_id !== ctx.tenantId) {
    throw assessmentNotFound();
  }

  const owner = readCreatedByMembershipId(assessment.config_json);
  const admin = await isAdminBypass(tx, ctx);
  const isOwner = owner === ctx.actorMembershipId;

  if (options?.learnerView || (!admin && !isOwner)) {
    if (assessment.status !== "PUBLISHED") {
      throw assessmentNotFound();
    }
  }

  const includeAnswerKeys = isOwner || admin;

  return {
    data: {
      ...mapAssessmentSummary(assessment),
      items: await hydrateAssessmentItems(tx, assessmentId, includeAnswerKeys),
      courseLesson: includeAnswerKeys ? await findCourseLessonOf(tx, assessmentId) : null,
    },
  };
}

/** The course lesson a quiz belongs to (its first, in course order), if any. */
async function findCourseLessonOf(tx: TenantTx, assessmentId: string) {
  const rows = await tx.$queryRaw<
    Array<{ course_id: string; course_title: string; lesson_id: string; lesson_title: string }>
  >`
    select
      c.id::text as course_id,
      c.title as course_title,
      l.id::text as lesson_id,
      l.title as lesson_title
    from lessons l
    inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
    inner join courses c on c.id = m.course_id and c.tenant_id = m.tenant_id
    where l.content_json->>'assessmentId' = ${assessmentId}
      and l.deleted_at is null
      and m.deleted_at is null
      and c.deleted_at is null
    order by c.created_at asc, m.position asc, l.position asc
    limit 1
  `;
  const row = rows[0];
  return row
    ? {
        courseId: row.course_id,
        courseTitle: row.course_title,
        lessonId: row.lesson_id,
        lessonTitle: row.lesson_title,
      }
    : null;
}

export async function getLearnerAssessmentOverview(
  tx: TenantTx,
  ctx: ServiceCtx,
  assessmentId: string,
) {
  const assessment = await assessmentsRepository.findById(tx, assessmentId);

  if (!assessment || assessment.tenant_id !== ctx.tenantId || assessment.status !== "PUBLISHED") {
    throw assessmentNotFound();
  }

  const config = extractAssessmentConfig(assessment.config_json);
  const attemptsUsed = await tx.attempt.count({
    where: {
      assessment_id: assessmentId,
      membership_id: ctx.actorMembershipId,
      status: { notIn: ["ABANDONED", "VOIDED"] },
    },
  });

  const itemCount = await assessmentsRepository.countAssessmentItems(tx, assessmentId);
  // Extra attempts an instructor granted count here too, as they do when starting.
  const allowed =
    config.attemptsAllowed + extraAttemptsGranted(assessment.config_json, ctx.actorMembershipId);
  const attemptsRemaining = allowed > attemptsUsed ? allowed - attemptsUsed : 0;
  const nextAttemptAt =
    attemptsRemaining > 0 && config.retakeWaitHours > 0
      ? nextAttemptAllowedAt(
          config,
          await attemptsRepository.findLastFinishedAt(tx, {
            assessmentId,
            membershipId: ctx.actorMembershipId,
          }),
        )
      : null;

  return {
    data: {
      id: assessment.id,
      title: assessment.title,
      description: readDescription(assessment.config_json),
      assessmentType: assessment.assessment_type as CreateAssessmentInput["assessmentType"],
      status: assessment.status as AssessmentLifecycleStatus,
      config: {
        attemptsAllowed: config.attemptsAllowed,
        retakeWaitHours: config.retakeWaitHours,
        timeLimitSeconds: config.timeLimitSeconds ?? null,
        passMarkPercent: config.passMarkPercent,
        shuffleItems: config.shuffleItems,
        shuffleOptions: config.shuffleOptions,
        secureMode: config.secureMode,
        proctoringLevel: config.proctoringLevel,
        l1ProctoringEnabled: config.l1ProctoringEnabled,
        showAnswersPolicy: config.showAnswersPolicy,
        questionsPerAttempt: config.questionsPerAttempt ?? null,
        negativeMarkPercent: config.negativeMarkPercent,
      },
      itemCount: questionsAskedPerAttempt(config, itemCount),
      attemptsUsed,
      attemptsRemaining,
      nextAttemptAt: nextAttemptAt?.toISOString() ?? null,
    },
  };
}

export async function updateAssessment(
  tx: TenantTx,
  ctx: ServiceCtx,
  assessmentId: string,
  input: UpdateAssessmentInput,
) {
  const assessment = await requireOwnedAssessment(tx, ctx, assessmentId);
  assertAssessmentEditable(assessment.status as AssessmentLifecycleStatus);
  const before = await assessmentSnapshot(tx, assessment, assessmentId);

  if (input.items) {
    await saveAssessmentItems(tx, {
      tenantId: ctx.tenantId,
      assessmentId,
      items: input.items,
    });
  }

  const currentConfig = extractAssessmentConfig(assessment.config_json);
  const mergedConfig: Record<string, unknown> = {
    ...currentConfig,
    ...(input.config ?? {}),
  };
  if (input.config?.timeLimitSeconds === null) {
    delete mergedConfig["timeLimitSeconds"];
  }
  if (input.config?.questionsPerAttempt === null) {
    delete mergedConfig["questionsPerAttempt"];
  }
  const nextConfig = AssessmentConfigSchema.parse(mergedConfig);
  const currentDescription = readDescription(assessment.config_json);
  const nextDescription = input.description !== undefined ? input.description : currentDescription;

  const updated = await assessmentsRepository.updateAssessment(tx, {
    assessmentId,
    ...(input.title != null ? { title: input.title } : {}),
    ...(input.assessmentType != null ? { assessmentType: input.assessmentType } : {}),
    configJson: buildAssessmentConfigJson({
      createdByMembershipId: ctx.actorMembershipId,
      description: nextDescription,
      config: nextConfig,
      preserved: preservedAssessmentConfig(assessment.config_json),
    }),
  });

  if (!updated) {
    throw assessmentNotFound();
  }

  const after = await assessmentSnapshot(tx, updated, assessmentId);
  await auditWriter.write(tx, assessmentAuditActor(ctx), {
    action: "assessment.updated",
    target: { type: "assessment", id: assessmentId },
    before,
    after,
    metadata: {
      changedFields: (Object.keys(after) as Array<keyof typeof after>).filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
      ),
    },
  });

  return {
    data: {
      ...mapAssessmentSummary(updated),
      items: await hydrateAssessmentItems(tx, assessmentId, true),
    },
  };
}

export async function deleteAssessment(tx: TenantTx, ctx: ServiceCtx, assessmentId: string) {
  const assessment = await requireOwnedAssessment(tx, ctx, assessmentId);

  const deleted = await assessmentsRepository.softDelete(tx, assessmentId);
  if (!deleted) {
    throw assessmentNotFound();
  }

  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "assessment.deleted",
      target: { type: "assessment", id: assessmentId },
      before: {
        id: assessment.id,
        title: assessment.title,
        status: assessment.status,
      },
      after: null,
      reason: null,
      metadata: {},
    },
  );

  return {
    data: {
      id: assessmentId,
      deleted: true as const,
    },
  };
}

export async function submitAssessmentForReview(
  tx: TenantTx,
  ctx: ServiceCtx,
  assessmentId: string,
  input: { reason?: string },
) {
  const assessment = await requireOwnedAssessment(tx, ctx, assessmentId);
  assertAssessmentPublishable(assessment.status as AssessmentLifecycleStatus);

  const itemCount = await assessmentsRepository.countAssessmentItems(tx, assessmentId);
  if (itemCount < 1) {
    throw assessmentPublishConflict("Assessment must contain at least one item before review.");
  }

  const workflow = await assessmentsRepository.findWorkflowDefinitionByKey(
    tx,
    "assessment.publish",
  );
  if (!workflow) {
    throw assessmentWorkflowNotConfigured();
  }

  const transition = await assessmentsRepository.insertWorkflowTransition(tx, {
    tenantId: ctx.tenantId,
    workflowDefinitionId: workflow.id,
    targetType: "assessment",
    targetId: assessmentId,
    fromState: "DRAFT",
    toState: "REVIEW",
    actorMembershipId: ctx.actorMembershipId,
    reason: input.reason ?? null,
    metadata: { action: "submit" },
  });

  await assessmentsRepository.updateStatus(tx, assessmentId, "REVIEW");

  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "assessment.submitted_for_review",
      target: { type: "assessment", id: assessmentId },
      before: { status: assessment.status },
      after: { status: "REVIEW", workflowTransitionId: transition.id },
      reason: input.reason ?? null,
      metadata: { workflowDefinitionId: workflow.id },
    },
  );

  await outbox.publish(tx, {
    ctx: {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      requestId: ctx.requestId,
    },
    eventType: "workflow.transitioned",
    aggregateType: "workflow_transition",
    aggregateId: transition.id,
    payload: {
      workflowTransitionId: transition.id,
      targetType: "assessment",
      targetId: assessmentId,
      action: "submit",
      fromState: "DRAFT",
      toState: "REVIEW",
    },
    idempotencyKey: `${ctx.requestId}:workflow.transitioned:${transition.id}`,
  });

  return {
    data: {
      id: assessmentId,
      status: "REVIEW" as const,
      submittedAt: new Date().toISOString(),
      workflowTransitionId: transition.id,
    },
  };
}

export async function publishAssessmentForTests(tx: TenantTx, assessmentId: string): Promise<void> {
  await assessmentsRepository.updateStatus(tx, assessmentId, "PUBLISHED");
}

export { assessmentNotEditable };
