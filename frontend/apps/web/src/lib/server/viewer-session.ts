import "server-only";

import { cache } from "react";
import { ServerApiError, serverApi } from "../server-api";
import { hasSessionCookie } from "./has-session-cookie";

/**
 * Whether this request comes from someone signed in, for pages that show one
 * thing to visitors and another to members (the public catalogue, the free
 * tools, the homepage title). An expired session counts as a visitor. Any
 * other failure counts as signed in, so the member's page handles it as before.
 * Never an authorization decision: the API still checks every request.
 */
export const hasSignedInViewer = cache(async (): Promise<boolean> => {
  if (!(await hasSessionCookie())) {
    return false;
  }
  try {
    await serverApi.get("/api/v1/me");
    return true;
  } catch (error) {
    return !(error instanceof ServerApiError && error.status === 401);
  }
});
