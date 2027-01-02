import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import type { z } from "zod";
import type { publicSitemapResponseSchema } from "@atlas/contracts/courses/public-sitemap.schemas";
import { serverApi } from "../lib/server-api";
import { resolvePlatformHost } from "../lib/server/platform-host-gate";
import { resolveRequestOriginFromHeaders } from "../lib/server/resolve-request-origin";

type PublicSitemapResponse = z.infer<typeof publicSitemapResponseSchema>;

/**
 * Each academy's sitemap, built per request from its own host: the home page,
 * the course catalogue, every public course, free preview lessons, the free
 * tools, the glossary, the results wall, the extra landing pages and, once published, the diagnostic. Only pages a visitor can open
 * without signing in.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const headerList = await headers();
  const origin = resolveRequestOriginFromHeaders(headerList);
  const home: MetadataRoute.Sitemap[number] = {
    url: `${origin}/`,
    changeFrequency: "weekly",
    priority: 1,
  };

  if (resolvePlatformHost(new URL(origin).host)) return [home];

  let data: PublicSitemapResponse["data"];
  try {
    ({ data } = await serverApi.get<PublicSitemapResponse>("/api/v1/public/sitemap"));
  } catch {
    // An academy that can't be read still gets a valid sitemap.
    return [home];
  }

  const entries: MetadataRoute.Sitemap = [
    home,
    { url: `${origin}/courses`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${origin}/tools`, changeFrequency: "monthly", priority: 0.6 },
  ];
  if (data.diagnosticAvailable) {
    entries.push({ url: `${origin}/diagnostic`, changeFrequency: "monthly", priority: 0.8 });
  }
  for (const course of data.courses) {
    entries.push({
      url: `${origin}/courses/${course.id}`,
      lastModified: course.updatedAt,
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }
  if (data.glossaryTerms.length > 0) {
    entries.push({ url: `${origin}/glossary`, changeFrequency: "weekly", priority: 0.7 });
  }
  for (const term of data.glossaryTerms) {
    entries.push({
      url: `${origin}/glossary/${term.slug}`,
      lastModified: term.updatedAt,
      changeFrequency: "monthly",
      priority: 0.6,
    });
  }
  if (data.resultsWallAvailable) {
    entries.push({ url: `${origin}/results`, changeFrequency: "weekly", priority: 0.6 });
  }
  for (const page of data.landingPages) {
    entries.push({
      url: `${origin}/p/${encodeURIComponent(page.slug)}`,
      changeFrequency: "monthly",
      priority: 0.7,
    });
  }
  for (const lesson of data.previewLessons) {
    entries.push({
      url: `${origin}/courses/${lesson.courseId}/lessons/${lesson.lessonId}`,
      lastModified: lesson.updatedAt,
      changeFrequency: "monthly",
      priority: 0.7,
    });
  }
  return entries;
}
