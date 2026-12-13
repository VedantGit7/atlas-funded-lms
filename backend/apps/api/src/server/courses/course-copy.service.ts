import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { outbox } from "@atlas/events";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { hasStudioAccess } from "@atlas/authorization";
import { courseCoverPath } from "@atlas/storage/course-cover.service";
import { readTenantDefaultTimezone } from "../tenant-settings/tenant-settings.service";
import { lessonQuizSlug } from "../lessons/lesson-quiz.service";
import { syncLessonLiveSession } from "../lessons/lesson-live-class.service";
import { LESSON_TITLE_MAX_LENGTH } from "../lessons/lesson-title.contract";
import { readStoredLiveClass } from "../lessons/live-class.contract";
import { quizAssessmentIdOf } from "../lessons/quiz-lessons";
import { lessonNotFound } from "../lessons/lessons.errors";
import {
  buildLessonContentJson,
  findLessonWithModuleAndCourse,
  prepareLessonPositionsForModule,
  resolveLessonType,
} from "../lessons/lessons.repository";
import { courseNotFound, moduleNotFound } from "./courses.errors";
import { findModuleWithCourse } from "./course-authoring.repository";
import { assertLessonEditable, assertModuleEditable } from "./course-state-guards";
import { canManageCourse } from "./course-studio-access";
import { assertNewInstructorsAreStaff } from "./course-instructors";
import {
  COURSE_TEMPLATE_METADATA_KEY,
  LAYOUT_LESSON_CONTENT_KEY,
  copyTitle,
  isCourseTemplate,
  type CourseLayout,
} from "./course-copy.contract";
import {
  courseCopyRepository,
  type CopySourceLesson,
  type CopySourceModule,
} from "./course-copy.repository";
import type { DuplicateCourseBody, DuplicateLessonBody } from "./course-copy.schemas";

/**
 * Copying courses, sections and lessons, templates and ready-made layouts
 * (QA review 1 section 6.1; S3.9).
 *
 * A copy is a draft that stands on its own: its lessons, sections and quizzes
 * are new records, its files get their own records (the stored file is shared;
 * nothing deletes a ready lesson file), and nothing learners did comes with
 * it: no enrolments, progress, reviews, comments or certificates. A lesson's
 * discussion thread and its "learners were told" mark stay behind, so the copy
 * announces itself when it goes live.
 */

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
};

type CopyRun = {
  ctx: ServiceCtx;
  /** Lessons in a template are never scheduled as live classes. */
  intoTemplate: boolean;
  academyTimeZone: string | null;
  lessons: number;
};

const ASSET_REFERENCE = /AssetReferenceId$/;
const ARTICLE_IMAGE =
  /(!\[[^\]\n]*\]\()asset:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\))/gi;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

function freeSlug(base: string, taken: Set<string>): string {
  const root = slugify(base) || "lesson";
  if (!taken.has(root)) return root;
  let candidate = `${root}-copy`;
  let n = 2;
  while (taken.has(candidate)) {
    candidate = `${root}-copy-${String(n)}`;
    n += 1;
  }
  return candidate;
}

async function freeCourseSlug(tx: TenantTx, title: string): Promise<string> {
  const root = slugify(title) || "course";
  if (!(await courseCopyRepository.courseSlugTaken(tx, root))) return root;
  let n = 2;
  while (await courseCopyRepository.courseSlugTaken(tx, `${root}-${String(n)}`)) n += 1;
  return `${root}-${String(n)}`;
}

async function audit(
  tx: TenantTx,
  ctx: ServiceCtx,
  action: string,
  target: { type: string; id: string },
  after: Record<string, unknown>,
  metadata: Record<string, unknown>,
): Promise<void> {
  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    { action, target, before: null, after, reason: null, metadata },
  );
}

async function academyTimeZoneOf(tx: TenantTx, run: CopyRun): Promise<string> {
  run.academyTimeZone ??= await readTenantDefaultTimezone(tx);
  return run.academyTimeZone;
}

/** The lesson's files, quiz and live class, rebuilt for the copy. */
type LessonAssetCopy = {
  assetType: string;
  provider: string;
  objectKeyOrUrl: string;
  metadataJson: unknown;
};

async function copyLessonContent(
  tx: TenantTx,
  run: CopyRun,
  source: CopySourceLesson,
  copy: { id: string; title: string },
): Promise<{ content: Record<string, unknown> | null; assets: LessonAssetCopy[] }> {
  const content: Record<string, unknown> = structuredClone(source.contentJson ?? {});
  delete content["learnersNotifiedAt"];
  delete content["discussionPostId"];

  const references = new Map<string, string>();
  const copyReference = async (referenceId: string): Promise<string> => {
    const known = references.get(referenceId);
    if (known) return known;
    const copied = await courseCopyRepository.copyStorageReference(tx, {
      referenceId,
      ownerId: source.id,
      newOwnerId: copy.id,
    });
    // A file that isn't this lesson's own (or isn't ready) keeps its old reference.
    const next = copied ?? referenceId;
    references.set(referenceId, next);
    return next;
  };

  for (const [key, value] of Object.entries(content)) {
    if (ASSET_REFERENCE.test(key) && typeof value === "string" && UUID.test(value)) {
      content[key] = await copyReference(value);
    }
  }

  if (typeof content["body"] === "string") {
    const body = content["body"];
    const ids = [...new Set([...body.matchAll(ARTICLE_IMAGE)].map((match) => match[2] ?? ""))];
    for (const id of ids) if (id) await copyReference(id.toLowerCase());
    content["body"] = body.replace(
      ARTICLE_IMAGE,
      (whole, open: string, id: string, close: string) =>
        `${open}asset:${references.get(id.toLowerCase()) ?? id}${close}`,
    );
  }

  // A course's quiz belongs to its lesson, so the copy gets its own: same
  // settings, same questions and marks, no attempts. A quiz shared from the
  // Assessments list stays shared.
  const assessmentId = quizAssessmentIdOf({
    contentJson: source.contentJson,
    videoUrl: source.videoUrl,
    videoProvider: source.videoProvider,
  });
  if (assessmentId) {
    const quiz = await courseCopyRepository.findAssessment(tx, assessmentId);
    // An assignment lesson owns its assessment the same way (S1.12).
    if (quiz?.assessmentType === "section_quiz" || quiz?.assessmentType === "assignment") {
      const config =
        quiz.configJson && typeof quiz.configJson === "object" && !Array.isArray(quiz.configJson)
          ? (quiz.configJson as Record<string, unknown>)
          : {};
      content["assessmentId"] = await courseCopyRepository.copyAssessment(tx, {
        sourceId: quiz.id,
        title: copy.title,
        slug: await lessonQuizSlug(tx, copy.id),
        configJson: { ...config, createdByMembershipId: run.ctx.actorMembershipId },
      });
    }
  }

  // Attachments uploaded to the lesson get their own records too.
  const assets: LessonAssetCopy[] = [];
  for (const asset of await courseCopyRepository.listLessonAssets(tx, source.id)) {
    assets.push({
      ...asset,
      objectKeyOrUrl: UUID.test(asset.objectKeyOrUrl)
        ? await copyReference(asset.objectKeyOrUrl.toLowerCase())
        : asset.objectKeyOrUrl,
    });
  }

  return { content: source.contentJson ? content : null, assets };
}

/** Copies one lesson into a section at a free position. */
async function copyLessonInto(
  tx: TenantTx,
  run: CopyRun,
  source: CopySourceLesson,
  target: {
    moduleId: string;
    courseId: string;
    position: number;
    title: string;
    takenSlugs: Set<string>;
  },
): Promise<string> {
  const id = randomUUID();
  const { content: contentJson, assets } = await copyLessonContent(tx, run, source, {
    id,
    title: target.title,
  });
  const slug = freeSlug(source.slug, target.takenSlugs);
  target.takenSlugs.add(slug);

  await courseCopyRepository.insertLesson(tx, {
    id,
    moduleId: target.moduleId,
    slug,
    title: target.title,
    contentJson,
    videoProvider: source.videoProvider,
    videoUrl: source.videoUrl,
    durationSeconds: source.durationSeconds,
    position: target.position,
  });
  for (const asset of assets) {
    await courseCopyRepository.insertLessonAsset(tx, { lessonId: id, ...asset });
  }
  await courseCopyRepository.copyLessonTags(tx, source.id, id);

  // The class keeps its time and settings; its live_sessions row follows so
  // reminders reach the copy's learners once it goes live.
  if (
    !run.intoTemplate &&
    resolveLessonType({
      contentJson,
      videoUrl: source.videoUrl,
      videoProvider: source.videoProvider,
    }) === "live"
  ) {
    const live = readStoredLiveClass(contentJson?.["live"], await academyTimeZoneOf(tx, run));
    if (live?.startsAt) {
      await syncLessonLiveSession(tx, { id, title: target.title, courseId: target.courseId }, live);
    }
  }

  run.lessons += 1;
  return id;
}

/** Copies a section and its lessons into a course at a free position. */
async function copyModuleInto(
  tx: TenantTx,
  run: CopyRun,
  source: CopySourceModule,
  target: { courseId: string; position: number; title: string },
): Promise<string> {
  const moduleId = await courseCopyRepository.insertModule(tx, {
    courseId: target.courseId,
    title: target.title,
    position: target.position,
    contentKind: source.contentKind,
    scormPackageReferenceId: null,
    scormLaunchPath: source.scormLaunchPath,
    scormVersion: source.scormVersion,
  });

  // A SCORM section's package is unpacked per section, so the copy's is
  // unpacked again from the same upload.
  if (source.scormPackageReferenceId) {
    const reference = await courseCopyRepository.copyStorageReference(tx, {
      referenceId: source.scormPackageReferenceId,
      ownerId: source.id,
      newOwnerId: moduleId,
    });
    if (reference) {
      await tx.$executeRaw`
        update course_modules set scorm_package_reference_id = ${reference}::uuid
        where id = ${moduleId}::uuid
      `;
      await outbox.publish(tx, {
        ctx: run.ctx,
        eventType: "course.module.scorm_processing_requested",
        aggregateType: "course_module",
        aggregateId: moduleId,
        payload: { moduleId, assetReferenceId: reference },
        idempotencyKey: `scorm:${moduleId}:${reference}:${run.ctx.requestId}`,
      });
    }
  }

  const lessons = await courseCopyRepository.listLessons(tx, source.id);
  const takenSlugs = new Set<string>();
  let position = 1;
  for (const lesson of lessons) {
    await copyLessonInto(tx, run, lesson, {
      moduleId,
      courseId: target.courseId,
      position,
      title: lesson.title,
      takenSlugs,
    });
    position += 1;
  }
  return moduleId;
}

function newRun(ctx: ServiceCtx, intoTemplate: boolean): CopyRun {
  return { ctx, intoTemplate, academyTimeZone: null, lessons: 0 };
}

/**
 * Duplicates a course, saves it as a template, or starts a course from a
 * template. Anyone who may create courses may use a template; copying a
 * course needs the right to manage it.
 */
export async function duplicateCourse(
  tx: TenantTx,
  ctx: ServiceCtx,
  courseId: string,
  input: DuplicateCourseBody,
) {
  const source = await courseCopyRepository.findCourse(tx, courseId);
  if (!source) throw courseNotFound();

  const fromTemplate = isCourseTemplate(source.metadataJson);
  const allowed = fromTemplate
    ? await hasStudioAccess({ tx, tenantId: ctx.tenantId, membershipId: ctx.actorMembershipId })
    : await canManageCourse(tx, ctx, {
        id: source.id,
        createdByMembershipId: source.createdByMembershipId,
      });
  if (!allowed) throw courseNotFound();

  const asTemplate = input.asTemplate === true;
  const title =
    input.title ?? (fromTemplate && !asTemplate ? source.title : copyTitle(source.title));

  const metadata: Record<string, unknown> = Object.fromEntries(
    Object.entries(structuredClone(source.metadataJson ?? {})).filter(
      ([key]) => key !== COURSE_TEMPLATE_METADATA_KEY,
    ),
  );
  if (asTemplate) metadata[COURSE_TEMPLATE_METADATA_KEY] = true;
  if (input.shortDescription !== undefined) metadata["shortDescription"] = input.shortDescription;

  const previousTags =
    metadata["tags"] && typeof metadata["tags"] === "object" && !Array.isArray(metadata["tags"])
      ? (metadata["tags"] as Record<string, unknown>)
      : {};
  if (input.category !== undefined || input.instructorMembershipIds !== undefined) {
    const nextTags: Record<string, unknown> = { ...previousTags };
    if (input.category !== undefined) {
      if (input.category) nextTags["category"] = input.category;
      else delete nextTags["category"];
    }
    if (input.instructorMembershipIds !== undefined) {
      nextTags["instructorMembershipIds"] = input.instructorMembershipIds;
    }
    await assertNewInstructorsAreStaff({
      tx,
      tenantId: ctx.tenantId,
      nextTags,
      previousTags: null,
    });
    metadata["tags"] = nextTags;
  }

  const newCourseId = await courseCopyRepository.insertCourse(tx, {
    slug: await freeCourseSlug(tx, title),
    title,
    description: input.description !== undefined ? input.description : source.description,
    metadata: {},
    ownerMembershipId: ctx.actorMembershipId,
  });

  // The course image gets its own record, owned by the copy.
  const coverAssetId =
    typeof metadata["coverAssetId"] === "string" ? metadata["coverAssetId"] : null;
  if (coverAssetId && UUID.test(coverAssetId)) {
    const copied = await courseCopyRepository.copyStorageReference(tx, {
      referenceId: coverAssetId,
      ownerId: source.id,
      newOwnerId: newCourseId,
    });
    if (copied) {
      metadata["coverAssetId"] = copied;
      if (metadata["coverKey"] === courseCoverPath(coverAssetId)) {
        metadata["coverKey"] = courseCoverPath(copied);
      }
    }
  }
  await tx.$executeRaw`
    update courses set metadata_json = ${JSON.stringify(metadata)}::jsonb
    where id = ${newCourseId}::uuid
  `;
  await courseCopyRepository.copyCourseTags(tx, source.id, newCourseId);

  const run = newRun(ctx, asTemplate);
  const modules = await courseCopyRepository.listModules(tx, source.id);
  let position = 1;
  for (const item of modules) {
    await copyModuleInto(tx, run, item, { courseId: newCourseId, position, title: item.title });
    position += 1;
  }

  await audit(
    tx,
    ctx,
    asTemplate
      ? "course.template_saved"
      : fromTemplate
        ? "course.created_from_template"
        : "course.duplicated",
    { type: "course", id: newCourseId },
    { id: newCourseId, title, status: "DRAFT", isTemplate: asTemplate },
    { sourceCourseId: source.id, sections: modules.length, lessons: run.lessons },
  );

  return {
    data: {
      id: newCourseId,
      title,
      isTemplate: asTemplate,
      sections: modules.length,
      lessons: run.lessons,
    },
  };
}

/** Duplicates a section, with its lessons, right after itself. */
export async function duplicateModule(tx: TenantTx, ctx: ServiceCtx, moduleId: string) {
  const module = await findModuleWithCourse({ tx, moduleId });
  if (
    !module ||
    module.tenantId !== ctx.tenantId ||
    !(await canManageCourse(tx, ctx, {
      id: module.courseId,
      createdByMembershipId: module.createdByMembershipId,
    }))
  ) {
    throw moduleNotFound();
  }
  assertModuleEditable(module.courseStatus);

  const source = await courseCopyRepository.findModule(tx, moduleId);
  if (!source) throw moduleNotFound();
  const course = await courseCopyRepository.findCourse(tx, module.courseId);

  const title = copyTitle(
    source.title,
    await courseCopyRepository.moduleTitlesInCourse(tx, module.courseId),
  );
  await courseCopyRepository.makeRoomForModuleAfter(tx, module.courseId, source.position);
  const run = newRun(ctx, isCourseTemplate(course?.metadataJson));
  const position = source.position + 1;
  const newModuleId = await copyModuleInto(tx, run, source, {
    courseId: module.courseId,
    position,
    title,
  });

  await audit(
    tx,
    ctx,
    "course.module.duplicated",
    { type: "course_module", id: newModuleId },
    { id: newModuleId, courseId: module.courseId, title, position },
    { sourceModuleId: moduleId, lessons: run.lessons },
  );

  return {
    data: {
      id: newModuleId,
      courseId: module.courseId,
      title,
      position,
      lessons: run.lessons,
    },
  };
}

function lessonsCantGoInScorm(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "A SCORM section holds its package, not lessons. Choose another section.",
  });
}

/**
 * Duplicates a lesson right after itself, or copies it to the end of another
 * section, in this course or another one the author may edit.
 */
export async function duplicateLesson(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  input: DuplicateLessonBody,
) {
  const lesson = await findLessonWithModuleAndCourse({ tx, lessonId });
  if (
    !lesson ||
    lesson.tenantId !== ctx.tenantId ||
    !(await canManageCourse(tx, ctx, {
      id: lesson.courseId,
      createdByMembershipId: lesson.createdByMembershipId,
    }))
  ) {
    throw lessonNotFound();
  }

  const targetModuleId = input.targetModuleId ?? lesson.moduleId;
  const target = await findModuleWithCourse({ tx, moduleId: targetModuleId });
  if (
    !target ||
    target.tenantId !== ctx.tenantId ||
    !(await canManageCourse(tx, ctx, {
      id: target.courseId,
      createdByMembershipId: target.createdByMembershipId,
    }))
  ) {
    throw moduleNotFound();
  }
  assertLessonEditable(target.courseStatus);
  if (target.contentKind === "scorm") throw lessonsCantGoInScorm();

  const sameSection = target.id === lesson.moduleId;
  const titles = await courseCopyRepository.lessonTitlesInModule(tx, target.id);
  const title =
    sameSection || titles.includes(lesson.title)
      ? copyTitle(lesson.title, titles, LESSON_TITLE_MAX_LENGTH)
      : lesson.title;

  await prepareLessonPositionsForModule({ tx, moduleId: target.id });
  const sources = await courseCopyRepository.listLessons(tx, lesson.moduleId);
  const source = sources.find((item) => item.id === lesson.id);
  if (!source) throw lessonNotFound();

  let position: number;
  if (sameSection) {
    position = source.position + 1;
    await courseCopyRepository.makeRoomForLessonAfter(tx, target.id, source.position);
  } else {
    position = (await courseCopyRepository.lessonTitlesInModule(tx, target.id)).length + 1;
  }

  const targetCourse = await courseCopyRepository.findCourse(tx, target.courseId);
  const run = newRun(ctx, isCourseTemplate(targetCourse?.metadataJson));
  const newLessonId = await copyLessonInto(tx, run, source, {
    moduleId: target.id,
    courseId: target.courseId,
    position,
    title,
    takenSlugs: await courseCopyRepository.lessonSlugsInModule(tx, target.id),
  });

  await audit(
    tx,
    ctx,
    "course.lesson.duplicated",
    { type: "lesson", id: newLessonId },
    { id: newLessonId, moduleId: target.id, courseId: target.courseId, title, position },
    { sourceLessonId: lesson.id, sourceCourseId: lesson.courseId },
  );

  return {
    data: {
      id: newLessonId,
      moduleId: target.id,
      courseId: target.courseId,
      title,
      position,
    },
  };
}

/** Adds a layout's sections and empty draft lessons to a new course. */
export async function addCourseLayout(
  tx: TenantTx,
  courseId: string,
  layout: CourseLayout,
): Promise<{ sections: number; lessons: number }> {
  let lessons = 0;
  let sectionPosition = 1;
  for (const section of layout.sections) {
    const moduleId = await courseCopyRepository.insertModule(tx, {
      courseId,
      title: section.title,
      position: sectionPosition,
      contentKind: "STANDARD",
      scormPackageReferenceId: null,
      scormLaunchPath: null,
      scormVersion: null,
    });
    const taken = new Set<string>();
    let lessonPosition = 1;
    for (const item of section.lessons) {
      const slug = freeSlug(item.title, taken);
      taken.add(slug);
      await courseCopyRepository.insertLesson(tx, {
        id: randomUUID(),
        moduleId,
        slug,
        title: item.title,
        contentJson: {
          ...buildLessonContentJson({ lessonType: item.type }),
          [LAYOUT_LESSON_CONTENT_KEY]: true,
        },
        videoProvider: null,
        videoUrl: null,
        durationSeconds: null,
        position: lessonPosition,
      });
      lessonPosition += 1;
      lessons += 1;
    }
    sectionPosition += 1;
  }
  return { sections: layout.sections.length, lessons };
}

/**
 * Whether a value holds any text outside HTML tags. Only an emptiness test:
 * nothing is rendered from it, so it splits on tags rather than strip them.
 */
function hasText(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return value.split(/<[^>]*>/).some((part) => part.trim().length > 0);
}

/**
 * Whether a lesson a layout added is still empty: an article without text,
 * a video without a video, a file lesson without its file, a quiz without
 * questions, an assignment learners can't hand in yet, a live class without
 * a time.
 */
async function isEmptyLayoutLesson(
  tx: TenantTx,
  lesson: {
    contentJson: Record<string, unknown> | null;
    videoUrl: string | null;
    videoProvider: string | null;
  },
): Promise<boolean> {
  const content = lesson.contentJson ?? {};
  const type = resolveLessonType(lesson);
  const hasFile = hasText(content["primaryAssetReferenceId"]);
  switch (type) {
    case "video":
      return !hasText(lesson.videoUrl) && !hasFile;
    case "pdf":
    case "audio":
    case "slides":
      return !hasFile;
    case "live":
      return !readStoredLiveClass(content["live"])?.startsAt;
    case "section_quiz":
    case "quiz":
    case "assignment": {
      const assessmentId = quizAssessmentIdOf(lesson);
      return (
        !assessmentId || (await courseCopyRepository.countAssessmentItems(tx, assessmentId)) === 0
      );
    }
    default:
      return !hasText(content["body"]) && !hasFile;
  }
}

function listTitles(titles: string[]): string {
  const shown = titles.slice(0, 3).map((title) => `"${title}"`);
  const more = titles.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${String(more)} more`;
  if (shown.length <= 1) return shown.join("");
  return `${shown.slice(0, -1).join(", ")} and ${shown.at(-1) ?? ""}`;
}

/**
 * Submitting for review: a template is never published, and lessons a layout
 * added must be filled in or deleted first, so an empty skeleton can't reach
 * learners.
 */
export async function assertCourseReadyToSubmit(
  tx: TenantTx,
  course: { id: string; metadataJson: Record<string, unknown> | null },
): Promise<void> {
  if (isCourseTemplate(course.metadataJson)) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 409,
      message:
        "Templates aren't published. Use this template to start a course, then submit that course.",
    });
  }

  const empty: string[] = [];
  for (const lesson of await courseCopyRepository.listLayoutLessons(tx, course.id)) {
    if (await isEmptyLayoutLesson(tx, lesson)) empty.push(lesson.title);
  }
  if (empty.length > 0) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: `Fill in or delete the lessons the layout added before publishing: ${listTitles(empty)} ${empty.length === 1 ? "is" : "are"} still empty.`,
    });
  }
}
