import type { z } from "zod";
import { PageGate } from "../../components/patterns/PageGate";
import { CourseCatalog } from "../../features/courses/course-catalog";
import { LearningPathCards } from "../../features/learning-paths/components/LearningPathCards";
import type { CourseFilterValues } from "../../features/courses/course-filters";
import { ServerApiError, serverApi } from "../../lib/server-api";
import { hasSignedInViewer } from "../../lib/server/viewer-session";
import { PublicCatalogPage } from "../../features/public/components/catalog/public-catalog.server";
import type { courseListResponseSchema } from "@atlas/contracts/courses/schemas";
import type { learningPathListResponseSchema } from "@atlas/contracts/learning-paths/learning-path.schemas";

type CourseListResponse = z.infer<typeof courseListResponseSchema>;
type LearningPathListResponse = z.infer<typeof learningPathListResponseSchema>;

type CoursesPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function readSearchParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = params[key];
  if (Array.isArray(value)) return value[0];
  return value;
}

function buildInitialFilters(
  params: Record<string, string | string[] | undefined>,
): CourseFilterValues {
  const filters: CourseFilterValues = {};
  const q = readSearchParam(params, "q");
  const stage = readSearchParam(params, "stage");
  const dimension = readSearchParam(params, "dimension");
  const persona = readSearchParam(params, "persona");
  const certificate = readSearchParam(params, "certificate");
  const sort = readSearchParam(params, "sort");

  if (q) filters.q = q;
  if (stage) filters.stage = stage;
  if (dimension) filters.dimension = dimension;
  if (persona) filters.persona = persona;
  if (certificate) filters.certificate = certificate;
  if (sort) filters.sort = sort;

  return filters;
}

export default async function CoursesPage({ searchParams }: CoursesPageProps) {
  const params = await searchParams;
  // Visitors browse the public catalogue (QA review 1 M3, D7).
  if (!(await hasSignedInViewer())) {
    return <PublicCatalogPage params={params} />;
  }
  const query = new URLSearchParams();

  for (const key of [
    "q",
    "stage",
    "dimension",
    "persona",
    "certificate",
    "sort",
    "cursor",
  ] as const) {
    const value = readSearchParam(params, key);
    if (value) query.set(key, value);
  }

  const path = query.size > 0 ? `/api/v1/courses?${query.toString()}` : "/api/v1/courses";

  try {
    const filtered = query.size > 0;
    const [catalog, paths] = await Promise.all([
      serverApi.get<CourseListResponse>(path),
      // Published learning paths sit above the courses on the unfiltered
      // catalogue (QA review 2 H19). The catalogue still shows without them.
      filtered
        ? Promise.resolve(null)
        : serverApi
            .get<LearningPathListResponse>("/api/v1/learning-paths?limit=6")
            .catch(() => null),
    ]);

    return (
      <PageGate state="ready" title="Course catalog">
        {paths && paths.data.items.length > 0 ? (
          <div className="mb-8">
            <LearningPathCards
              paths={paths.data.items}
              heading="Learning paths"
              description="Follow a path to take courses and assessments in order."
            />
          </div>
        ) : null}
        <CourseCatalog
          initialItems={catalog.data.items}
          pageInfo={catalog.data.pageInfo}
          initialFilters={buildInitialFilters(params)}
        />
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError) {
      if (error.status === 401 || error.status === 403) {
        return (
          <PageGate
            state="denied"
            title="Course catalog"
            deniedMessage="Sign in with an active membership to browse courses."
          />
        );
      }

      if (error.code === "MEMBERSHIP_SUSPENDED") {
        return (
          <PageGate
            state="denied"
            title="Course catalog"
            deniedMessage="Your membership is suspended and cannot access the course catalog."
          />
        );
      }
    }

    throw error;
  }
}
