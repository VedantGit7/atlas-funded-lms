import "server-only";

import { cache } from "react";
import { notFound } from "next/navigation";
import type {
  PublicCourseDetail as PublicCourseDetailData,
  PublicCourseDetailResponse,
  PublicCourseListResponse,
} from "@atlas/contracts/courses/public-courses.schemas";
import type {
  PublicPreviewLesson as PublicPreviewLessonData,
  PublicPreviewLessonResponse,
} from "@atlas/contracts/lessons/public-lesson.schemas";
import { headers } from "next/headers";
import { ServerApiError, serverApi } from "../../../../lib/server-api";
import { loadPublicBootstrap } from "../../../../lib/server/bootstrap";
import { resolveAcademyName } from "../../../../lib/branding/document-title";
import { resolveRequestOriginFromHeaders } from "../../../../lib/server/resolve-request-origin";
import { JsonLdScript } from "../../seo/JsonLdScript";
import { buildCourseJsonLd, type AcademyRef } from "../../seo/structured-data";
import { PublicCourseCatalog } from "./PublicCourseCatalog";
import { PublicCourseDetail } from "./PublicCourseDetail";
import { readPublicPlan } from "./public-catalog-model";
import { publicLandingServerApi } from "../../../../modules/public/public-landing.server-api";
import { homePageWhatsappHref, resolveHomePage } from "../landing/home-page-content";

type SearchParams = Record<string, string | string[] | undefined>;

const SORTS = new Set(["updated_desc", "title_asc", "title_desc"]);

function first(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

/** The catalogue a visitor sees at /courses (QA review 1 M3). */
export async function PublicCatalogPage({ params }: { params: SearchParams }) {
  const plan = readPublicPlan(params["plan"]);
  const q = first(params["q"])?.slice(0, 200) ?? null;
  const sortParam = first(params["sort"]);
  const sort = sortParam && SORTS.has(sortParam) ? sortParam : null;
  const cursor = first(params["cursor"]);

  const query = new URLSearchParams({ limit: "24" });
  if (q) query.set("q", q);
  if (sort) query.set("sort", sort);
  if (cursor) query.set("cursor", cursor);

  const list = await serverApi
    .get<PublicCourseListResponse>(`/api/v1/public/courses?${query.toString()}`)
    .catch((error: unknown) => {
      // A stale or edited cursor: start again from the first page.
      if (cursor && error instanceof ServerApiError && error.status === 400) {
        return serverApi.get<PublicCourseListResponse>(
          `/api/v1/public/courses?${new URLSearchParams({
            limit: "24",
            ...(q ? { q } : {}),
            ...(sort ? { sort } : {}),
          }).toString()}`,
        );
      }
      throw error;
    });

  return (
    <PublicCourseCatalog
      courses={list.data.items}
      nextCursor={list.data.pageInfo.hasNextPage ? list.data.pageInfo.nextCursor : null}
      paged={Boolean(cursor)}
      plan={plan}
      q={q}
      sort={sort}
    />
  );
}

/** One published course for visitors, or null when there is no such course. */
export const loadPublicCourse = cache(
  async (courseId: string): Promise<PublicCourseDetailData | null> => {
    try {
      const response = await serverApi.get<PublicCourseDetailResponse>(
        `/api/v1/public/courses/${encodeURIComponent(courseId)}`,
      );
      return response.data;
    } catch (error) {
      if (error instanceof ServerApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  },
);

/**
 * The academy's "Chat on WhatsApp" link for a course (Admin › Branding › Home
 * Page), or null when it's off. Never fails the page.
 */
export const loadWhatsappHref = cache(async (courseTitle: string): Promise<string | null> => {
  const landing = await publicLandingServerApi
    .getLanding("home")
    .then((response) => response.data)
    .catch(() => null);
  if (!landing) return null;
  const page = resolveHomePage(landing.homePage, landing.diagnosticAvailable === true);
  return homePageWhatsappHref(page, courseTitle);
});

/** A free preview lesson for visitors, or null when it isn't one. */
export const loadPublicPreviewLesson = cache(
  async (courseId: string, lessonId: string): Promise<PublicPreviewLessonData | null> => {
    try {
      const response = await serverApi.get<PublicPreviewLessonResponse>(
        `/api/v1/public/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}`,
      );
      return response.data;
    } catch (error) {
      if (error instanceof ServerApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  },
);

/** A course's page for a visitor (QA review 1 M3, D7). */
export async function PublicCoursePage({
  courseId,
  params,
}: {
  courseId: string;
  params: SearchParams;
}) {
  const course = await loadPublicCourse(courseId);
  if (!course) {
    notFound();
  }
  const [academy, whatsappHref] = await Promise.all([
    loadAcademyRef(),
    loadWhatsappHref(course.title),
  ]);
  return (
    <>
      <JsonLdScript data={buildCourseJsonLd(course, academy)} />
      <PublicCourseDetail
        course={course}
        plan={readPublicPlan(params["plan"])}
        whatsappHref={whatsappHref}
      />
    </>
  );
}

/** The academy's name and address, for structured data on public pages. */
export async function loadAcademyRef(): Promise<AcademyRef> {
  const origin = resolveRequestOriginFromHeaders(await headers());
  const bootstrap = await loadPublicBootstrap().catch(() => null);
  return { origin, name: bootstrap ? resolveAcademyName(bootstrap) : null };
}
