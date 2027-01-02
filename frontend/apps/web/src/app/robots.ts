import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { resolveRequestOriginFromHeaders } from "../lib/server/resolve-request-origin";

/** Signed-in areas and account pages: nothing there for a search engine. */
const PRIVATE_PATHS = [
  "/admin",
  "/studio",
  "/platform",
  "/settings",
  "/profile",
  "/review",
  "/attempts",
  "/api/",
  "/login",
  "/signup",
  "/join",
  "/invite",
  "/reset-password",
  "/verify-email",
];

/** Each academy's robots.txt points at its own sitemap. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = resolveRequestOriginFromHeaders(await headers());
  return {
    rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    sitemap: `${origin}/sitemap.xml`,
  };
}
