import type { TenantTx } from "@atlas/db";
import { listPublishedLandingSlugs } from "@atlas/domain-branding";
import { diagnosticRepository } from "../diagnostics/diagnostic.repository";
import { listPublishedGlossarySlugs } from "../glossary/glossary.service";
import { listPublishedCoursesPaginated } from "./courses.repository";
import { courseListQuerySchema } from "./schemas";
import type { PublicSitemapResponse } from "./public-sitemap.schemas";

/** Stands in for "no learner", as in the public catalogue. */
const NO_MEMBERSHIP = "00000000-0000-0000-0000-000000000000";

/** Search engines read at most 50,000 addresses from one sitemap file. */
const MAX_COURSES = 1000;
const MAX_PREVIEW_LESSONS = 5000;
const PAGE_SIZE = 50;

type PreviewLessonRow = { course_id: string; lesson_id: string; updated_at: Date };

/**
 * The academy's public pages for its sitemap: published courses from the same
 * query the public catalogue uses, their free preview lessons, and whether a
 * diagnostic is published. One transaction, so one query at a time.
 */
export async function getPublicSitemap(
  tx: TenantTx,
  tenantId: string,
): Promise<PublicSitemapResponse> {
  const courses: Array<{ id: string; updatedAt: Date }> = [];
  let cursor: string | null = null;
  do {
    const page = await listPublishedCoursesPaginated({
      tx,
      membershipId: NO_MEMBERSHIP,
      query: courseListQuerySchema.parse({
        limit: PAGE_SIZE,
        sort: "updated_desc",
        ...(cursor ? { cursor } : {}),
      }),
    });
    for (const item of page.items) courses.push({ id: item.id, updatedAt: item.updatedAt });
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.nextCursor : null;
  } while (cursor && courses.length < MAX_COURSES);

  const courseIds = courses.slice(0, MAX_COURSES).map((course) => course.id);
  const previewRows =
    courseIds.length === 0
      ? []
      : await tx.$queryRaw<PreviewLessonRow[]>`
          select cm.course_id::text as course_id, l.id::text as lesson_id, l.updated_at
          from lessons l
          join course_modules cm on cm.id = l.module_id and cm.tenant_id = l.tenant_id
          where cm.course_id = any(${courseIds}::uuid[])
            and cm.status = 'PUBLISHED' and cm.deleted_at is null
            and l.status = 'PUBLISHED' and l.deleted_at is null
            and jsonb_typeof(l.content_json) = 'object'
            and (l.content_json ->> 'isPreview') = 'true'
          order by cm.course_id, cm.position, l.position
          limit ${MAX_PREVIEW_LESSONS}
        `;

  const diagnostic = await diagnosticRepository.findPublishedDiagnosticAssessment(tx, tenantId);
  const landingSlugs = await listPublishedLandingSlugs(tx);
  const glossary = await listPublishedGlossarySlugs(tx);
  const approvedResults = await tx.$queryRaw<Array<{ found: boolean }>>`
    select exists(select 1 from results_wall_entries where status = 'APPROVED') as found
  `;

  return {
    data: {
      courses: courses.slice(0, MAX_COURSES).map((course) => ({
        id: course.id,
        updatedAt: course.updatedAt.toISOString(),
      })),
      previewLessons: previewRows.map((row) => ({
        courseId: row.course_id,
        lessonId: row.lesson_id,
        updatedAt: row.updated_at.toISOString(),
      })),
      diagnosticAvailable: diagnostic !== null,
      landingPages: landingSlugs.map((slug) => ({ slug })),
      glossaryTerms: glossary.map((term) => ({
        slug: term.slug,
        updatedAt: term.updatedAt.toISOString(),
      })),
      resultsWallAvailable: approvedResults[0]?.found === true,
    },
  };
}
