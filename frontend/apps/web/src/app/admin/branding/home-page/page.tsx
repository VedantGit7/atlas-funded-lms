import type { HomePageResponse } from "@atlas/domain-branding/schemas/home-page";
import { AdminPageGate } from "../../../../components/patterns/AdminPageGate";
import { HomePageEditor } from "../_components/HomePageEditor";
import { ServerApiError, serverApi } from "../../../../lib/server-api";

export default async function HomePageSettingsPage() {
  try {
    const homePage = await serverApi.get<HomePageResponse>("/api/v1/branding/home-page");

    return (
      <AdminPageGate screenId="T6" state="ready" title="Home Page">
        <div className="mx-auto max-w-7xl">
          <HomePageEditor initial={homePage.data} />
        </div>
      </AdminPageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <AdminPageGate
          screenId="T6"
          state="denied"
          title="Home Page"
          deniedMessage="You do not have permission to manage branding."
        />
      );
    }

    throw error;
  }
}
