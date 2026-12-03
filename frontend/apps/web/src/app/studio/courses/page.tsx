import type { z } from "zod";
import { PageGate } from "../../../components/patterns/PageGate";
import { CourseManager } from "../../../features/studio/courses/course-manager";
import { ServerApiError, serverApi } from "../../../lib/server-api";
import type { studioCourseListResponseSchema } from "@atlas/contracts/courses/schemas";

type StudioCourseListResponse = z.infer<typeof studioCourseListResponseSchema>;

type StudioCoursesPageProps = {
  searchParams: Promise<{ view?: string | string[] }>;
};

export default async function StudioCoursesPage({ searchParams }: StudioCoursesPageProps) {
  const { view } = await searchParams;
  try {
    const [courses, templates] = await Promise.all([
      serverApi.get<StudioCourseListResponse>("/api/v1/courses?view=studio&limit=100"),
      // Templates are a side list (S3.9); the courses still show if it fails.
      serverApi
        .get<StudioCourseListResponse>("/api/v1/courses?view=studio&kind=templates&limit=100")
        .then((response) => response.data.items)
        .catch(() => []),
    ]);

    return (
      <PageGate state="ready" title="Courses">
        <CourseManager
          courses={courses.data.items}
          templates={templates}
          initialView={view === "templates" ? "templates" : "courses"}
          canCreate
        />
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError) {
      if (error.status === 401 || error.status === 403) {
        return (
          <PageGate
            state="denied"
            title="Courses"
            deniedMessage="You do not have permission to manage courses."
          />
        );
      }
    }

    if (error instanceof ServerApiError) {
      return (
        <PageGate
          state="error"
          title="Courses"
          errorMessage={`Failed to load courses. Request ID: ${error.requestId}`}
        />
      );
    }

    throw error;
  }
}
