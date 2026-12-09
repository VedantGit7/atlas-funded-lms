import "server-only";

import { cookies } from "next/headers";
import { resolveSafeRedirectPath } from "../auth/safe-redirect";

const COOKIE_NAME = "atlas_signup_return";
const ONE_DAY_SECONDS = 60 * 60 * 24;

/**
 * Where a visitor was headed when they signed up, such as the course they
 * chose from the public catalogue (QA review 1 M4). The emailed link finishes
 * the sign-up, so the page is kept in this browser until then.
 */
export async function rememberSignupReturn(next: string | null): Promise<void> {
  const path = resolveSafeRedirectPath(next);
  const jar = await cookies();
  if (!path) {
    jar.delete(COOKIE_NAME);
    return;
  }
  jar.set(COOKIE_NAME, path, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_DAY_SECONDS,
  });
}

/** The remembered page, once: it is cleared as it is read. */
export async function takeSignupReturn(): Promise<string | null> {
  const jar = await cookies();
  const path = resolveSafeRedirectPath(jar.get(COOKIE_NAME)?.value ?? null);
  jar.delete(COOKIE_NAME);
  return path;
}
