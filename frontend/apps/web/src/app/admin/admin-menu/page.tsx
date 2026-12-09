import { AdminPageGate } from "../../../components/patterns/AdminPageGate";
import { AdminMenuLayoutPage } from "../../../features/admin/admin-menu/AdminMenuLayoutPage";
import type { AdminMenuLayout } from "../../../features/admin/admin-navigation";
import { ServerApiError, serverApi } from "../../../lib/server-api";

type AdminMenuResponse = { data: { layout: AdminMenuLayout } };

export default async function AdminMenuLayoutPageRoute() {
  try {
    const response = await serverApi.get<AdminMenuResponse>("/api/v1/tenant-settings/admin-menu");

    return (
      <AdminPageGate screenId="T101" state="ready" title="Admin menu">
        <AdminMenuLayoutPage initialLayout={response.data.layout} />
      </AdminPageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <AdminPageGate
          screenId="T101"
          state="denied"
          title="Admin menu"
          deniedMessage="You do not have permission to change the admin menu."
        />
      );
    }

    if (error instanceof ServerApiError) {
      return (
        <AdminPageGate
          screenId="T101"
          state="error"
          title="Admin menu"
          errorMessage={`Failed to load the admin menu setting. Request ID: ${error.requestId}`}
        />
      );
    }

    throw error;
  }
}
