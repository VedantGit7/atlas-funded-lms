import type { TenantTx } from "@atlas/db";
import type { ResourceRef } from "@atlas/authorization";
import { getLoadedCourseProjection } from "./load-course-resource-ref";
import { courseNotFound } from "./courses.errors";
import {
  findCourseAuthProjection,
  findEnrollmentForMembership,
  listPublishedCourseModules,
  listPublishedCoursesPaginated,
  readCourseCatalogMeta,
  readCoursePricing,
} from "./courses.repository";
import {
  courseTags,
  loadCourseDetailExtras,
  readCourseCategory,
  readCourseFaqs,
  readCourseOutcomes,
  readCoursePromoVideoUrl,
  readCourseShortDescription,
} from "./course-presentation";
import type { CourseListQuery } from "./schemas";
import { studioCourseListQuerySchema, type CourseDetailQuery } from "./course-authoring-schemas";
import {
  getCourseForBuilder,
  listCourseModulesForBuilderService,
  listStudioCourses,
} from "./course-authoring.service";

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId?: string;
};

function learnerMetadataProjection(metadata: Record<string, unknown> | null): {
  coverKey: string | null;
  tags: Record<string, unknown> | undefined;
} {
  if (!metadata) {
    return { coverKey: null, tags: undefined };
  }

  const coverKey =
    typeof metadata["coverKey"] === "string"
      ? metadata["coverKey"]
      : typeof metadata["thumbnailKey"] === "string"
        ? metadata["thumbnailKey"]
        : null;

  const tags =
    metadata["tags"] && typeof metadata["tags"] === "object" && !Array.isArray(metadata["tags"])
      ? (metadata["tags"] as Record<string, unknown>)
      : undefined;

  return { coverKey, tags };
}

function assertLearnerVisiblePublishedCourse(status: string): void {
  if (status !== "PUBLISHED") {
    throw courseNotFound();
  }
}

export async function listPublishedCourses(tx: TenantTx, ctx: ServiceCtx, query: CourseListQuery) {
  if (query.view === "studio") {
    return listStudioCourses(
      tx,
      {
        tenantId: ctx.tenantId,
        actorMembershipId: ctx.actorMembershipId,
        requestId: ctx.requestId ?? "list",
      },
      studioCourseListQuerySchema.parse(query),
    );
  }

  const result = await listPublishedCoursesPaginated({
    tx,
    membershipId: ctx.actorMembershipId,
    query,
  });

  return {
    data: {
      items: result.items.map((item) => ({
        id: item.id,
        slug: item.slug,
        title: item.title,
        description: item.description,
        status: item.status,
        coverKey: item.coverKey,
        tags: item.tags,
        accessTier: item.accessTier,
        priceCents: item.priceCents,
        currency: item.currency,
        locked: item.locked,
        level: item.level,
        category: item.category,
        featured: item.featured,
        trending: item.trending,
        compareAtPriceCents: item.compareAtPriceCents,
        durationSeconds: item.durationSeconds,
        lessonCount: item.lessonCount,
        studentCount: item.studentCount,
        instructor: item.instructor,
        progressPct: item.progressPct,
        ratingAverage: item.ratingAverage,
        ratingCount: item.ratingCount,
        enrollmentStatus: item.enrollmentStatus,
        updatedAt: item.updatedAt.toISOString(),
      })),
      pageInfo: result.pageInfo,
    },
  };
}

export async function getPublishedCourseDetail(
  tx: TenantTx,
  ctx: ServiceCtx,
  courseId: string,
  query?: CourseDetailQuery,
  resource?: ResourceRef,
) {
  if (query?.view === "studio") {
    return getCourseForBuilder(
      tx,
      {
        tenantId: ctx.tenantId,
        actorMembershipId: ctx.actorMembershipId,
        requestId: ctx.requestId ?? "detail",
      },
      courseId,
    );
  }

  return getLearnerCourseDetail(tx, ctx, courseId, resource);
}

/** The learner's view of a published course (also the public catalogue's). */
export async function getLearnerCourseDetail(
  tx: TenantTx,
  ctx: ServiceCtx,
  courseId: string,
  resource?: ResourceRef,
) {
  const loaded = getLoadedCourseProjection(tx, ctx, courseId, resource);
  const course = loaded?.course ?? (await findCourseAuthProjection({ tx, courseId }));

  if (!course || course.tenantId !== ctx.tenantId) {
    throw courseNotFound();
  }

  assertLearnerVisiblePublishedCourse(course.status);

  const enrollment = loaded
    ? loaded.enrollment
    : await findEnrollmentForMembership({
        tx,
        courseId,
        membershipId: ctx.actorMembershipId,
      });

  const meta = learnerMetadataProjection(course.metadataJson);
  const pricing = readCoursePricing(course.metadataJson);
  const catalog = readCourseCatalogMeta(course.metadataJson);
  const enrollmentStatus = enrollment ? ("enrolled" as const) : ("not_enrolled" as const);

  const tags = courseTags(course.metadataJson);
  const { instructors, studentCount, resumeLessonId } = await loadCourseDetailExtras({
    tx,
    courseId,
    tags,
    createdByMembershipId: course.createdByMembershipId,
    enrolledMembershipId: enrollment != null ? ctx.actorMembershipId : null,
  });

  return {
    data: {
      id: course.id,
      slug: course.slug,
      title: course.title,
      description: course.description,
      status: "PUBLISHED" as const,
      coverKey: meta.coverKey,
      accessTier: pricing.accessTier,
      priceCents: pricing.priceCents,
      currency: pricing.currency,
      locked: pricing.accessTier === "PAID" && enrollmentStatus !== "enrolled",
      compareAtPriceCents: catalog.compareAtPriceCents,
      enrollmentStatus,
      enrolledAt: enrollment?.enrolledAt.toISOString() ?? null,
      resumeLessonId,
      shortDescription: readCourseShortDescription(course.metadataJson),
      level: catalog.level,
      category: readCourseCategory(course.metadataJson),
      instructors,
      outcomes: readCourseOutcomes(tags),
      faqs: readCourseFaqs(tags),
      promoVideoUrl: readCoursePromoVideoUrl(tags),
      studentCount,
      updatedAt: course.updatedAt.toISOString(),
      createdAt: course.createdAt.toISOString(),
    },
  };
}

export async function getPublishedCourseModules(
  tx: TenantTx,
  ctx: ServiceCtx,
  courseId: string,
  query?: CourseDetailQuery,
) {
  if (query?.view === "studio") {
    return listCourseModulesForBuilderService(
      tx,
      {
        tenantId: ctx.tenantId,
        actorMembershipId: ctx.actorMembershipId,
        requestId: ctx.requestId ?? "modules",
      },
      courseId,
    );
  }

  const course = await findCourseAuthProjection({ tx, courseId });

  if (!course || course.tenantId !== ctx.tenantId) {
    throw courseNotFound();
  }

  assertLearnerVisiblePublishedCourse(course.status);

  const modules = await listPublishedCourseModules({ tx, courseId });

  return {
    data: {
      items: modules,
    },
  };
}

export { findCourseAuthProjection, findEnrollmentForMembership };
