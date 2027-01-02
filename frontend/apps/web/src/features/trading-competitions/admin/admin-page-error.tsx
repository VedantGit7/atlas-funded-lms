import { AdminPageGate } from "../../../components/patterns/AdminPageGate";
import type { AdminScreenId } from "../../admin/admin-route-registry";
import { ServerApiError } from "../../../lib/server-api";
import { notOnPlanMessage } from "@/lib/plan-messages";

/** The admin gate to show when a competition page's data can't be loaded. */
export function adminCompetitionPageError(error: unknown, screenId: AdminScreenId, title: string) {
  if (!(error instanceof ServerApiError)) throw error;
  if (error.status === 403 && error.code === "ENTITLEMENT_REQUIRED") {
    return (
      <AdminPageGate
        screenId={screenId}
        state="denied"
        title={title}
        deniedMessage={notOnPlanMessage("Trading competitions", { plural: true })}
      />
    );
  }
  if (error.status === 401 || error.status === 403) {
    return (
      <AdminPageGate
        screenId={screenId}
        state="denied"
        title={title}
        deniedMessage="You don't have permission to manage trading competitions."
      />
    );
  }
  if (error.status === 404) {
    return (
      <AdminPageGate
        screenId={screenId}
        state="not_found"
        title={title}
        notFoundMessage="This competition doesn't exist or was removed."
      />
    );
  }
  return (
    <AdminPageGate
      screenId={screenId}
      state="error"
      title={title}
      errorMessage={`The competition couldn't be loaded. Try again. (Reference ${error.requestId})`}
    />
  );
}
