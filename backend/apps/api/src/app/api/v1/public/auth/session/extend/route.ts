import { NextResponse } from "next/server";
import { createPublicRouteHandler } from "@atlas/api";
import { applyAuthSession, authRequestContext, extendSessionWithBetterAuth } from "@atlas/auth";
import { routeMetadata } from "./route.metadata";

/**
 * Keeps someone who uses the academy signed in: the browser calls this at most
 * twice a day, and a remembered session older than a day gets its 30 days
 * again. Pages can't do this themselves, because only a route's own response
 * can set the cookie. The answer is the same with no session, an expired one,
 * or one that isn't to be remembered.
 */
export const POST = createPublicRouteHandler(routeMetadata, async ({ req }) => {
  const session = await extendSessionWithBetterAuth({ ctx: authRequestContext(req) });
  const response = NextResponse.json({ data: { ok: true } });
  applyAuthSession({ response, session });
  return response;
});
