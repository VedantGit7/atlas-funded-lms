import { PageGate } from "../../../components/patterns/PageGate";
import { SwipePracticeClient } from "../../../features/practice/components/SwipePracticeClient";
import type { z } from "zod";
import type { courseDetailResponseSchema } from "@atlas/contracts/courses/schemas";
import { ServerApiError, serverApi } from "../../../lib/server-api";
import { practiceServerApi } from "@/modules/practice/practice.server-api";

type CourseDetailResponse = z.infer<typeof courseDetailResponseSchema>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PracticePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The course a "Practise this course" link came from, if it can be loaded. */
async function loadCourse(courseId: string | undefined) {
  if (!courseId || !UUID_PATTERN.test(courseId)) return null;
  return serverApi
    .get<CourseDetailResponse>(`/api/v1/courses/${courseId}`)
    .then((response) => ({ id: response.data.id, title: response.data.title }))
    .catch(() => null);
}

export default async function PracticePage({ searchParams }: PracticePageProps) {
  const query = await searchParams;
  const courseParam = typeof query["course"] === "string" ? query["course"] : undefined;
  try {
    const [due, course] = await Promise.all([
      practiceServerApi.getDueQueue({ limit: 20 }),
      loadCourse(courseParam),
    ]);

    return (
      <PageGate state="ready" title="Practice">
        <SwipePracticeClient initialDue={due.data} course={course} />
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <PageGate
          state="denied"
          title="Practice"
          deniedMessage="You do not have permission to start practice."
        />
      );
    }

    if (error instanceof ServerApiError) {
      return (
        <PageGate
          state="error"
          title="Practice"
          errorMessage={`Failed to load practice. Request ID: ${error.requestId}`}
        />
      );
    }

    throw error;
  }
}
