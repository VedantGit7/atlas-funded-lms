import { NextResponse, type NextRequest } from "next/server";
import { APP_ICON_SIZES, appIconSource, appIconVersion } from "../../../lib/branding/app-icon";
import {
  fetchAppIconSource,
  renderAppIcon,
  renderDefaultAppIcon,
} from "../../../lib/branding/app-icon-image";
import { loadPublicBootstrap } from "../../../lib/server/bootstrap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHED_ICONS = 60;
const icons = new Map<string, Buffer>();

/**
 * The academy's home screen icon. Its uploaded pictures have links that stop
 * working after minutes, while a phone keeps an app's icon address for good.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ size: string }> },
): Promise<Response> {
  const requested = (await params).size;
  const size = APP_ICON_SIZES.find((known) => String(known) === requested);
  if (!size) return new NextResponse(null, { status: 404 });

  const branding = await loadPublicBootstrap().catch(() => null);
  const source = branding ? appIconSource(branding) : null;
  const version = appIconVersion(source);
  const key = `${branding?.tenantId ?? "platform"}:${version}:${String(size)}`;

  let icon = source ? icons.get(key) : undefined;
  if (!icon && source) {
    try {
      const picture = await fetchAppIconSource(source);
      if (picture) icon = await renderAppIcon(picture, size);
    } catch {
      // An unreadable picture (an .ico, or storage not answering) gets the default below.
    }
    if (icon) {
      const oldest = icons.keys().next().value;
      if (icons.size >= CACHED_ICONS && oldest) icons.delete(oldest);
      icons.set(key, icon);
    }
  }

  const current = icon !== undefined && request.nextUrl.searchParams.get("v") === version;
  const body =
    icon ?? (await renderDefaultAppIcon(size, branding?.themeCssVars?.["--brand-primary"]));
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "content-type": "image/png",
      // Per host: each academy has its own address, so nothing is shared between them.
      "cache-control": current ? "public, max-age=31536000, immutable" : "public, max-age=300",
    },
  });
}
