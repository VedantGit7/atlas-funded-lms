import type { z } from "zod";
import { PageGate } from "../../../../components/patterns/PageGate";
import { AttemptResultPanel } from "../../../../features/assessments/components/attempt-result";
import { ServerApiError, serverApi } from "../../../../lib/server-api";
import type {
  attemptRunnerResponseSchema,
  learnerAssessmentOverviewResponseSchema,
} from "../../../../features/assessments/assessment-response-schemas";

type AttemptResponse = z.infer<typeof attemptRunnerResponseSchema>;
type OverviewResponse = z.infer<typeof learnerAssessmentOverviewResponseSchema>;

/** Attempts left and when the next may start; null when it can't be read. */
async function loadNextTry(assessmentId: string) {
  try {
    const overview = await serverApi.get<OverviewResponse>(
      `/api/v1/assessments/${assessmentId}?view=learner`,
    );
    return {
      attemptsRemaining: overview.data.attemptsRemaining,
      nextAttemptAt: overview.data.nextAttemptAt ?? null,
    };
  } catch {
    return null;
  }
}

type AttemptResultPageProps = {
  params: Promise<{ id: string }>;
};

export default async function AttemptResultPage({ params }: AttemptResultPageProps) {
  const { id } = await params;

  try {
    const attempt = await serverApi.get<AttemptResponse>(`/api/v1/attempts/${id}`);
    const nextTry =
      attempt.data.passed === true ? null : await loadNextTry(attempt.data.assessmentId);

    return (
      <PageGate state="ready" title="Attempt result">
        <main>
          <AttemptResultPanel attempt={attempt.data} nextTry={nextTry} />
        </main>
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 403 || error.status === 404)) {
      return (
        <PageGate
          state="denied"
          title="Attempt result"
          deniedMessage="You do not have access to this attempt result."
        />
      );
    }

    if (error instanceof ServerApiError) {
      return (
        <PageGate
          state="error"
          title="Attempt result"
          errorMessage={`Failed to load attempt result. Request ID: ${error.requestId}`}
        />
      );
    }

    throw error;
  }
}
