import type { LandingPagesResponse } from "@atlas/contracts/domain-branding/schemas/landing-pages";
import { AdminPageGate } from "../../../../components/patterns/AdminPageGate";
import { LandingPagesEditor } from "../_components/LandingPagesEditor";
import { ServerApiError, serverApi } from "../../../../lib/server-api";

export default async function LandingPagesSettingsPage() {
  try {
    const landing = await serverApi.get<LandingPagesResponse>("/api/v1/branding/landing-pages");
    return (
      <AdminPageGate screenId="T6" state="ready" title="Landing pages">
        <LandingPagesEditor initial={landing.data.pages} />
      </AdminPageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <AdminPageGate
          screenId="T6"
          state="denied"
          title="Landing pages"
          deniedMessage="You do not have permission to manage branding."
        />
      );
    }
    throw error;
  }
}
