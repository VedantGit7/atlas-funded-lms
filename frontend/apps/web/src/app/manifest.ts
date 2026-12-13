import type { MetadataRoute } from "next";
import { appIconPath, appIconSource } from "../lib/branding/app-icon";
import {
  resolveAppShortName,
  resolveDocumentDescription,
  resolveDocumentTitle,
} from "../lib/branding/document-title";
import { loadPublicBootstrap } from "../lib/server/bootstrap";

export const dynamic = "force-dynamic";

/** The canvas is the same for every academy; only accents follow its brand (globals.css). */
const CANVAS = "#ffffff";

/** What a phone needs to offer the academy as an app: its name, icon and start page. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const branding = await loadPublicBootstrap().catch(() => null);
  const source = branding ? appIconSource(branding) : null;
  const icons = ([192, 512] as const).flatMap((size) =>
    (["any", "maskable"] as const).map((purpose) => ({
      src: appIconPath(size, source),
      sizes: `${String(size)}x${String(size)}`,
      type: "image/png",
      purpose,
    })),
  );

  return {
    id: "/",
    name: resolveDocumentTitle(branding ?? {}),
    short_name: resolveAppShortName(branding ?? {}),
    description: branding?.seoDescription ?? resolveDocumentDescription(branding ?? {}),
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: CANVAS,
    theme_color: CANVAS,
    icons,
  };
}
