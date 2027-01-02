import { PageGate } from "../../../components/patterns/PageGate";
import { ServerApiError } from "../../../lib/server-api";
import { notInAcademyMessage } from "../../../lib/plan-messages";

/** The gate for a failed load on any learner competition page. */
export function competitionPageError(error: unknown, title: string) {
  if (!(error instanceof ServerApiError)) throw error;
  if (error.code === "ENTITLEMENT_REQUIRED") {
    return (
      <PageGate
        state="denied"
        title={title}
        deniedMessage={notInAcademyMessage("Trading competitions", { plural: true })}
      />
    );
  }
  if (error.status === 404) {
    return (
      <PageGate
        state="not_found"
        title={title}
        notFoundMessage="This competition doesn't exist or isn't open to you."
      />
    );
  }
  if (error.status === 400 || error.status === 409) {
    // The API explains these in words meant for the learner.
    return <PageGate state="error" title={title} errorMessage={error.message} />;
  }
  if (error.status === 401 || error.status === 403) {
    return (
      <PageGate
        state="denied"
        title={title}
        deniedMessage="You don't have access to trading competitions."
      />
    );
  }
  return (
    <PageGate
      state="error"
      title={title}
      errorMessage={`This page didn't load. Try again in a moment. Request ID: ${error.requestId}`}
    />
  );
}
