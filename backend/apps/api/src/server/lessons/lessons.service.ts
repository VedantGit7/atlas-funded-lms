import type { TenantTx } from "@atlas/db";
import type { ResourceRef } from "@atlas/authorization";
import { getLoadedLessonProjection } from "../courses/load-course-resource-ref";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { readTenantDefaultTimezone } from "../tenant-settings/tenant-settings.service";
import { validateProviderVideoRef } from "@atlas/storage/provider-video.service";
import { createLessonAssetDownload } from "@atlas/storage/lesson-asset.service";
import { findModuleWithCourse } from "../courses/course-authoring.repository";
import { moduleNotFound } from "../courses/courses.errors";
import { findEnrollmentForMembership } from "../courses/courses.repository";
import { assertLessonEditable, validateLessonPositions } from "../courses/course-state-guards";
import type {
  CreateLessonBody,
  LessonDetailQuery,
  LessonPlayerContent,
  StudioLessonType,
  UpdateLessonBody,
} from "./lesson-schemas";
import type { LessonRow } from "./lessons.repository";
import { studioLessonTypeSchema } from "./lesson-schemas";
import { lessonEnrollmentRequired, lessonNotFound } from "./lessons.errors";
import {
  archiveLessonRecord,
  buildLessonContentJson,
  ensureLessonTypeInContentJson,
  findLessonWithModuleAndCourse,
  findNextLessonPosition,
  insertLesson,
  isLessonLearnerVisible,
  lessonSlugExists,
  listLessonsForModuleBuilder,
  listPublishedLessonNavigation,
  listPublishedLessonsForModule,
  mapContentFields,
  mergeLessonContentJson,
  moveLessonToModule,
  prepareLessonPositionsForModule,
  repositionLessonInModule,
  resolveLessonType,
  updateLessonRecord,
} from "./lessons.repository";
import { findLessonProgress } from "./lesson-progress.repository";
import {
  loadLessonCompletionRule,
  mediaProgressProjection,
  readMediaProgress,
  type LessonCompletionRule,
} from "./lesson-completion-rule";
import {
  boundPositionSeconds,
  computePositionSeconds,
  computeProgressPct,
} from "./lesson-progress-guards";
import { listTagIdsForLessons, listTagsForLesson, mapTagSummary } from "../tags/tags.service";
import { parseContentMetadata, getEffectiveFeatures } from "./lesson-content-metadata";
import { findStorageReferenceById } from "./lesson-assets.repository";
import { resolveArticleImages } from "./lesson-article-images";
import { buildPlayerContent } from "./lesson-player-content";
import { assessmentsRepository } from "../assessments/assessments.repository";
import { loadQuizSummary } from "./quiz-summary";
import type { LessonPlayerFile } from "./lesson-schemas";
import { canManageCourse } from "../courses/course-studio-access";

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
};

type VideoProvider = "youtube" | "vimeo" | "bunny";

/** Stands in for "no learner" when a visitor reads a free preview lesson. */
const NO_VISITOR_MEMBERSHIP = "00000000-0000-0000-0000-000000000000";

function asVideoProvider(value: string | null): VideoProvider | null {
  if (value === "youtube" || value === "vimeo" || value === "bunny") {
    return value;
  }
  return null;
}

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

async function requireOwnedModule(tx: TenantTx, ctx: ServiceCtx, moduleId: string) {
  const module = await findModuleWithCourse({ tx, moduleId });

  if (!module || module.tenantId !== ctx.tenantId) {
    throw moduleNotFound();
  }

  if (
    !(await canManageCourse(tx, ctx, {
      id: module.courseId,
      createdByMembershipId: module.createdByMembershipId,
    }))
  ) {
    throw moduleNotFound();
  }

  return module;
}

async function requireOwnedLesson(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  const lesson = await findLessonWithModuleAndCourse({ tx, lessonId });

  if (!lesson || lesson.tenantId !== ctx.tenantId) {
    throw lessonNotFound();
  }

  if (
    !(await canManageCourse(tx, ctx, {
      id: lesson.courseId,
      createdByMembershipId: lesson.createdByMembershipId,
    }))
  ) {
    throw lessonNotFound();
  }

  return lesson;
}

function resolveVideoFields(input: { videoProvider?: string; videoUrl?: string }): {
  videoProvider: string | null;
  videoUrl: string | null;
} {
  if (input.videoProvider && input.videoUrl) {
    const validated = validateProviderVideoRef({
      provider: input.videoProvider,
      url: input.videoUrl,
    });
    return { videoProvider: validated.provider, videoUrl: validated.url };
  }

  if (input.videoProvider === undefined && input.videoUrl === undefined) {
    return { videoProvider: null, videoUrl: null };
  }

  throw new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 400,
    message: "Both videoProvider and videoUrl are required when updating video.",
  });
}

function mapProgressProjection(
  progress: Awaited<ReturnType<typeof findLessonProgress>>,
  durationSeconds: number | null,
  rule: LessonCompletionRule,
) {
  const media = mediaProgressProjection(rule, readMediaProgress(progress?.mediaProgress));
  if (!progress) {
    return {
      status: "not_started" as const,
      progressPct: 0,
      positionSeconds: computePositionSeconds(0, durationSeconds),
      completedAt: null,
      lastSeenAt: null,
      media,
    };
  }

  return {
    status: progress.status,
    progressPct: progress.progressPct,
    positionSeconds:
      progress.positionSeconds ?? computePositionSeconds(progress.progressPct, durationSeconds),
    completedAt: progress.completedAt?.toISOString() ?? null,
    lastSeenAt: progress.lastSeenAt?.toISOString() ?? null,
    media,
  };
}

function normalizeLessonType(value: string | null | undefined): StudioLessonType | null {
  if (!value) return null;
  const parsed = studioLessonTypeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function mapStudioLessonOutlineItem(item: {
  id: string;
  slug: string;
  title: string;
  position: number;
  status: string;
  lessonType?: string | null;
  videoUrl?: string | null;
  durationSeconds: number | null;
  hiddenFromSyllabus?: boolean;
}) {
  const lessonType =
    normalizeLessonType(item.lessonType) ??
    normalizeLessonType(item.videoUrl?.trim() ? "video" : null);

  return {
    id: item.id,
    slug: item.slug,
    title: item.title,
    position: item.position,
    status: item.status as "DRAFT" | "REVIEW" | "PUBLISHED" | "ARCHIVED",
    ...(lessonType != null ? { lessonType } : { lessonType: null as StudioLessonType | null }),
    videoUrl: item.videoUrl ?? null,
    durationSeconds: item.durationSeconds,
  };
}

export async function listLessonsForModule(
  tx: TenantTx,
  ctx: ServiceCtx,
  moduleId: string,
  query?: LessonDetailQuery,
) {
  if (query?.view === "studio") {
    await requireOwnedModule(tx, ctx, moduleId);
    const items = await listLessonsForModuleBuilder({ tx, moduleId, tagId: query.tagId });
    const tagMap = await listTagIdsForLessons({
      tx,
      tenantId: ctx.tenantId,
      lessonIds: items.map((item) => item.id),
    });

    return {
      data: {
        items: items.map((item) => ({
          ...mapStudioLessonOutlineItem(item),
          tags: (tagMap.get(item.id) ?? []).map(mapTagSummary),
        })),
      },
    };
  }

  const module = await findModuleWithCourse({ tx, moduleId });
  if (!module || module.tenantId !== ctx.tenantId || module.courseStatus !== "PUBLISHED") {
    throw moduleNotFound();
  }

  const enrollment = await findEnrollmentForMembership({
    tx,
    courseId: module.courseId,
    membershipId: ctx.actorMembershipId,
  });

  if (!enrollment) {
    throw lessonEnrollmentRequired();
  }

  const items = await listPublishedLessonsForModule({
    tx,
    moduleId,
    tagId: query?.tagId,
    publicTagFilter: Boolean(query?.tagId),
  });
  const tagMap = await listTagIdsForLessons({
    tx,
    tenantId: ctx.tenantId,
    lessonIds: items.map((item) => item.id),
    publicOnly: true,
  });

  return {
    data: {
      items: items.map((item) => ({
        id: item.id,
        slug: item.slug,
        title: item.title,
        position: item.position,
        durationSeconds: item.durationSeconds,
        tags: (tagMap.get(item.id) ?? []).map(mapTagSummary),
      })),
    },
  };
}

/**
 * The SCORM lesson type is switched off (owner decision D10, S1.11): it has no
 * editor and learners only get the zip to download. SCORM *sections* work and
 * stay. Lessons that already are SCORM keep their type.
 */
function assertLessonTypeOffered(lessonType: string | undefined, currentType?: string | null) {
  if (lessonType === "scorm" && currentType !== "scorm") {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "SCORM lessons aren't available. Add a SCORM section to the course instead.",
    });
  }
}

export async function createLesson(
  tx: TenantTx,
  ctx: ServiceCtx,
  moduleId: string,
  input: CreateLessonBody,
) {
  const module = await requireOwnedModule(tx, ctx, moduleId);
  assertLessonEditable(module.courseStatus);
  assertLessonTypeOffered(input.lessonType);

  const slug = input.slug ?? slugifyTitle(input.title);
  if (!slug) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Lesson slug could not be generated.",
    });
  }

  if (await lessonSlugExists({ tx, moduleId, slug })) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 409,
      message: "A lesson with this slug already exists in the module.",
    });
  }

  const video =
    input.videoProvider && input.videoUrl
      ? resolveVideoFields({ videoProvider: input.videoProvider, videoUrl: input.videoUrl })
      : { videoProvider: null, videoUrl: null };

  await prepareLessonPositionsForModule({ tx, moduleId });
  const position = input.position ?? (await findNextLessonPosition({ tx, moduleId }));

  const created = await insertLesson({
    tx,
    tenantId: ctx.tenantId,
    moduleId,
    slug,
    title: input.title,
    contentJson: buildLessonContentJson({
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.lessonType !== undefined ? { lessonType: input.lessonType } : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.isPreview !== undefined ? { isPreview: input.isPreview } : {}),
    }),
    videoProvider: video.videoProvider,
    videoUrl: video.videoUrl,
    durationSeconds: input.durationSeconds ?? null,
    position,
  });

  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "course.lesson.created",
      target: { type: "lesson", id: created.id },
      before: null,
      after: { id: created.id, moduleId, title: input.title, position },
      reason: null,
      metadata: {},
    },
  );

  const items = await listLessonsForModuleBuilder({ tx, moduleId });
  validateLessonPositions(items.map((item) => item.position));
  const lesson = items.find((item) => item.id === created.id);

  return {
    data: lesson
      ? mapStudioLessonOutlineItem(lesson)
      : {
          id: created.id,
          slug,
          title: input.title,
          position,
          status: "DRAFT" as const,
          lessonType: normalizeLessonType(input.lessonType ?? null),
          videoUrl: null as string | null,
          durationSeconds: input.durationSeconds ?? null,
        },
  };
}

/**
 * The lesson's main file (PDF, audio, slides), signed for download.
 *
 * Only a ready file uploaded for this very lesson is served: a reference from
 * another lesson, or one still uploading, gives null. Signing failures also
 * give null, so the player shows "file unavailable" instead of failing.
 */
async function signPrimaryFile(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  contentJson: unknown,
): Promise<LessonPlayerFile | null> {
  const metadata = parseContentMetadata(contentJson);
  const referenceId = metadata.primaryAssetReferenceId;
  if (typeof referenceId !== "string" || !referenceId.trim()) return null;

  try {
    const reference = await findStorageReferenceById({ tx, storageReferenceId: referenceId });
    if (!reference || reference.status !== "READY" || reference.resourceId !== lessonId) {
      return null;
    }
    const signed = await createLessonAssetDownload(
      tx,
      { tenantId: ctx.tenantId },
      { assetReferenceId: referenceId },
    );
    return {
      name: reference.fileName,
      url: signed.data.url,
      contentType: reference.contentType,
      expiresAt: signed.data.expiresAt,
    };
  } catch {
    return null;
  }
}

async function playerContentFor(
  tx: TenantTx,
  ctx: ServiceCtx,
  lesson: {
    id: string;
    contentJson: unknown;
    videoUrl: string | null;
    videoProvider: string | null;
  },
  /** `learner`: the quiz card shows the viewer's attempts. `studio`: nobody's. */
  viewer: "learner" | "studio",
) {
  const lessonType = resolveLessonType({
    contentJson: lesson.contentJson,
    videoUrl: lesson.videoUrl,
    videoProvider: lesson.videoProvider,
  });
  const built = buildPlayerContent({
    lessonType,
    contentJson: lesson.contentJson,
    primaryFile: await signPrimaryFile(tx, ctx, lesson.id, lesson.contentJson),
    ...(lessonType === "live" ? { academyTimeZone: await readTenantDefaultTimezone(tx) } : {}),
  });
  // Images uploaded into the article get a fresh signed link (QA review 1 m19).
  const content = {
    ...built,
    body: await resolveArticleImages(tx, ctx, lesson.id, built.body),
  };
  if (content.kind === "assignment" && content.assessmentId) {
    const [item] = await assessmentsRepository.listAssessmentItems(tx, content.assessmentId);
    return {
      ...content,
      maxMarks: item ? Number(item.points) : null,
      quiz: await loadQuizSummary(tx, {
        tenantId: ctx.tenantId,
        assessmentId: content.assessmentId,
        membershipId: viewer === "learner" ? ctx.actorMembershipId : null,
      }),
    };
  }
  if (content.kind === "quiz" && content.assessmentId) {
    return {
      ...content,
      quiz: await loadQuizSummary(tx, {
        tenantId: ctx.tenantId,
        assessmentId: content.assessmentId,
        membershipId: viewer === "learner" ? ctx.actorMembershipId : null,
      }),
    };
  }
  return content;
}

export async function getLessonForEditor(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  const lesson = await requireOwnedLesson(tx, ctx, lessonId);
  const content = mapContentFields(lesson.contentJson);
  const tags = await listTagsForLesson({
    tx,
    tenantId: ctx.tenantId,
    lessonId,
  });

  return {
    data: {
      id: lesson.id,
      courseId: lesson.courseId,
      moduleId: lesson.moduleId,
      slug: lesson.slug,
      title: lesson.title,
      description: content.description,
      lessonType: resolveLessonType({
        contentJson: lesson.contentJson,
        videoUrl: lesson.videoUrl,
        videoProvider: lesson.videoProvider,
      }),
      content: content.content,
      videoProvider: asVideoProvider(lesson.videoProvider),
      videoUrl: lesson.videoUrl,
      durationSeconds: lesson.durationSeconds,
      position: lesson.position,
      status: lesson.status,
      moduleStatus: lesson.moduleStatus,
      courseStatus: lesson.courseStatus,
      isPreview: content.isPreview,
      tags: tags.map(mapTagSummary),
      playerContent: await playerContentFor(tx, ctx, lesson, "studio"),
    },
  };
}

/**
 * A free preview lesson's content for a visitor: what the lesson shows, with
 * nothing tied to a learner. Live classes (their meeting links) and
 * assignments stay for enrolled learners, and a quiz shows only that there is
 * one: taking it needs an account. Null when there is nothing to show.
 */
export async function buildPublicPreviewContent(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  lesson: Pick<LessonRow, "id" | "contentJson" | "videoUrl" | "videoProvider">,
): Promise<LessonPlayerContent | null> {
  const visitor: ServiceCtx = { ...ctx, actorMembershipId: NO_VISITOR_MEMBERSHIP };
  const content = await playerContentFor(tx, visitor, lesson, "studio");
  switch (content.kind) {
    case "article":
    case "video":
      return content;
    case "file":
      return content.fileType === "scorm" ? null : content;
    case "quiz":
      return { kind: "quiz", assessmentId: null, body: content.body, quiz: null };
    default:
      return null;
  }
}

export async function getLessonForPlayer(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  resource?: ResourceRef,
) {
  const loaded = getLoadedLessonProjection(tx, ctx, lessonId, resource);
  const lesson = loaded?.lesson ?? (await findLessonWithModuleAndCourse({ tx, lessonId }));

  if (!lesson || lesson.tenantId !== ctx.tenantId) {
    throw lessonNotFound();
  }

  if (!isLessonLearnerVisible(lesson)) {
    throw lessonNotFound();
  }

  const enrollment = loaded
    ? loaded.enrollment
    : await findEnrollmentForMembership({
        tx,
        courseId: lesson.courseId,
        membershipId: ctx.actorMembershipId,
      });

  if (!enrollment) {
    throw lessonEnrollmentRequired();
  }

  const content = mapContentFields(lesson.contentJson);
  const contentMetadata = parseContentMetadata(lesson.contentJson);
  const features = getEffectiveFeatures(lesson);

  // Resolve thumbnail URL if thumbnailAssetReferenceId exists
  let thumbnailUrl: string | null = null;
  if (contentMetadata.thumbnailAssetReferenceId) {
    try {
      const signed = await createLessonAssetDownload(
        tx,
        { tenantId: ctx.tenantId },
        { assetReferenceId: contentMetadata.thumbnailAssetReferenceId },
      );
      thumbnailUrl = signed.data.url;
    } catch {
      thumbnailUrl = null;
    }
  }

  const progress = await findLessonProgress({
    tx,
    lessonId,
    membershipId: ctx.actorMembershipId,
  });
  const navigation = await listPublishedLessonNavigation({
    tx,
    courseId: lesson.courseId,
    currentLessonId: lessonId,
  });
  const tags = await listTagsForLesson({
    tx,
    tenantId: ctx.tenantId,
    lessonId,
    publicOnly: true,
  });

  return {
    data: {
      id: lesson.id,
      courseId: lesson.courseId,
      moduleId: lesson.moduleId,
      slug: lesson.slug,
      title: lesson.title,
      description: content.description,
      lessonType: resolveLessonType({
        contentJson: lesson.contentJson,
        videoUrl: lesson.videoUrl,
        videoProvider: lesson.videoProvider,
      }),
      content: await playerContentFor(tx, ctx, lesson, "learner"),
      videoProvider: asVideoProvider(lesson.videoProvider),
      videoUrl: lesson.videoUrl,
      durationSeconds: lesson.durationSeconds,
      position: lesson.position,
      progress: mapProgressProjection(
        progress,
        lesson.durationSeconds,
        await loadLessonCompletionRule(tx, lesson),
      ),
      navigation,
      tags: tags.map(mapTagSummary),
      features,
      thumbnailUrl,
      transcriptText: contentMetadata.transcriptText ?? null,
    },
  };
}

export async function getLesson(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  query?: LessonDetailQuery,
  resource?: ResourceRef,
) {
  if (query?.view === "studio") {
    return getLessonForEditor(tx, ctx, lessonId);
  }

  return getLessonForPlayer(tx, ctx, lessonId, resource);
}

export async function updateLesson(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  input: UpdateLessonBody,
) {
  const lesson = await requireOwnedLesson(tx, ctx, lessonId);
  assertLessonEditable(lesson.courseStatus);
  assertLessonTypeOffered(
    input.lessonType,
    resolveLessonType({
      contentJson: lesson.contentJson,
      videoUrl: lesson.videoUrl,
      videoProvider: lesson.videoProvider,
    }),
  );

  if (input.moduleId && input.moduleId !== lesson.moduleId) {
    const targetModule = await requireOwnedModule(tx, ctx, input.moduleId);
    if (targetModule.courseId !== lesson.courseId) {
      throw new AtlasHttpError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Lesson can only be moved within the same course.",
      });
    }

    if (
      await lessonSlugExists({
        tx,
        moduleId: input.moduleId,
        slug: input.slug ?? lesson.slug,
      })
    ) {
      throw new AtlasHttpError({
        code: "VALIDATION_ERROR",
        status: 409,
        message: "A lesson with this slug already exists in the target section.",
      });
    }

    await moveLessonToModule({
      tx,
      lessonId,
      sourceModuleId: lesson.moduleId,
      targetModuleId: input.moduleId,
      ...(input.position !== undefined ? { targetPosition: input.position } : {}),
    });
  } else if (input.position !== undefined && input.position !== lesson.position) {
    await repositionLessonInModule({
      tx,
      moduleId: lesson.moduleId,
      lessonId,
      targetPosition: input.position,
    });
  }

  if (input.slug && input.slug !== lesson.slug) {
    if (
      await lessonSlugExists({
        tx,
        moduleId: lesson.moduleId,
        slug: input.slug,
        excludeLessonId: lessonId,
      })
    ) {
      throw new AtlasHttpError({
        code: "VALIDATION_ERROR",
        status: 409,
        message: "A lesson with this slug already exists in the module.",
      });
    }
  }

  let videoProvider: string | null | undefined;
  let videoUrl: string | null | undefined;

  if (input.videoProvider !== undefined || input.videoUrl !== undefined) {
    if (input.videoProvider && input.videoUrl) {
      const validated = resolveVideoFields({
        videoProvider: input.videoProvider,
        videoUrl: input.videoUrl,
      });
      videoProvider = validated.videoProvider;
      videoUrl = validated.videoUrl;
    } else {
      throw new AtlasHttpError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Both videoProvider and videoUrl are required when updating video.",
      });
    }
  }

  // A live class is saved through PUT /lessons/:id/live, which checks the date,
  // time zone and links and keeps reminders in step (S3.6).
  if (
    input.content &&
    typeof input.content === "object" &&
    !Array.isArray(input.content) &&
    "live" in input.content
  ) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Save a live class's date, time and links with the live class form.",
    });
  }

  const mergedContentJson = mergeLessonContentJson(lesson.contentJson, {
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.lessonType !== undefined ? { lessonType: input.lessonType } : {}),
    ...(input.content !== undefined ? { content: input.content } : {}),
    ...(input.isPreview !== undefined ? { isPreview: input.isPreview } : {}),
  });

  const assetFileHint =
    input.content && typeof input.content === "object" && !Array.isArray(input.content)
      ? typeof input.content["primaryAssetFileName"] === "string"
        ? input.content["primaryAssetFileName"]
        : null
      : null;

  const contentJson = ensureLessonTypeInContentJson({
    contentJson: mergedContentJson,
    videoUrl: videoUrl ?? lesson.videoUrl,
    videoProvider: videoProvider ?? lesson.videoProvider,
    assetFileHint,
  });

  await updateLessonRecord({
    tx,
    lessonId,
    ...(input.slug !== undefined ? { slug: input.slug } : {}),
    ...(input.title !== undefined ? { title: input.title } : {}),
    contentJson,
    ...(videoProvider !== undefined ? { videoProvider } : {}),
    ...(videoUrl !== undefined ? { videoUrl } : {}),
    ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
  });

  const targetModuleId = input.moduleId ?? lesson.moduleId;
  const items = await listLessonsForModuleBuilder({ tx, moduleId: targetModuleId });
  validateLessonPositions(items.map((item) => item.position));

  if (input.moduleId && input.moduleId !== lesson.moduleId) {
    const sourceItems = await listLessonsForModuleBuilder({ tx, moduleId: lesson.moduleId });
    validateLessonPositions(sourceItems.map((item) => item.position));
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
      action: "course.lesson.updated",
      target: { type: "lesson", id: lessonId },
      before: { title: lesson.title, slug: lesson.slug },
      after: { title: input.title ?? lesson.title, slug: input.slug ?? lesson.slug },
      reason: null,
      metadata: {},
    },
  );

  return getLessonForEditor(tx, ctx, lessonId);
}

export async function archiveOrDeleteLesson(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  const lesson = await requireOwnedLesson(tx, ctx, lessonId);
  assertLessonEditable(lesson.courseStatus);

  await archiveLessonRecord({ tx, lessonId, moduleId: lesson.moduleId });

  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "course.lesson.deleted",
      target: { type: "lesson", id: lessonId },
      before: { title: lesson.title, slug: lesson.slug },
      after: null,
      reason: null,
      metadata: {},
    },
  );

  return {
    data: {
      id: lessonId,
      deleted: true as const,
    },
  };
}

export { boundPositionSeconds, computeProgressPct };
