import { createHash } from "node:crypto";
import type { PublicBootstrapData } from "../server/bootstrap";

/** Android's two required sizes, and the iPhone home screen's. */
export const APP_ICON_SIZES = [180, 192, 512] as const;
export type AppIconSize = (typeof APP_ICON_SIZES)[number];

type Logos = Pick<PublicBootstrapData, "faviconUrl" | "logoLightUrl" | "logoDarkUrl">;

/** The favicon is meant to be square; the logos stand in as they do for the tab icon. */
export function appIconSource(branding: Logos): string | null {
  return branding.faviconUrl ?? branding.logoLightUrl ?? branding.logoDarkUrl;
}

/**
 * Changes when the academy uploads a new picture, and only then: the link to a
 * picture is signed again on every request.
 */
export function appIconVersion(source: string | null): string {
  if (!source) return "default";
  const url = new URL(source);
  const picture = `${url.pathname}?${url.searchParams.get("key") ?? ""}`;
  return createHash("sha256").update(picture).digest("hex").slice(0, 12);
}

export function appIconPath(size: AppIconSize, source: string | null): string {
  return `/app-icon/${String(size)}?v=${appIconVersion(source)}`;
}
