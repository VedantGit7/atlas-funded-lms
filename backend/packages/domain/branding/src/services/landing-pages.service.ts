import type { TenantTx } from "@atlas/db";
import {
  LandingPageEntrySchema,
  UpdateLandingPagesRequestSchema,
  isLandingPageSlug,
  type LandingPageEntry,
} from "../schemas/landing-pages";
import { getTenantBranding, upsertTenantBrandingDraft } from "../repositories/branding.repository";
import { readRuntimeBrandingProjection } from "./runtime-branding.service";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The extra pages kept in a landing copy, in the order they were saved. */
export function landingPagesOf(copy: unknown): LandingPageEntry[] {
  const pages: LandingPageEntry[] = [];
  for (const [slug, value] of Object.entries(asRecord(copy))) {
    if (!isLandingPageSlug(slug)) continue;
    const entry = asRecord(value);
    if (Object.keys(entry).length === 0) continue;
    const parsed = LandingPageEntrySchema.safeParse({ headline: slug, ...entry, slug });
    if (parsed.success) pages.push(parsed.data);
  }
  return pages;
}

/** The extra pages as the admin last saved them (the draft). */
export async function getLandingPages(tx: TenantTx): Promise<LandingPageEntry[]> {
  const row = await getTenantBranding(tx);
  if (!row) throw new Error("BRANDING_NOT_FOUND");
  return landingPagesOf(row.public_landing_copy_json);
}

/**
 * Replace the extra pages in the branding draft. The home page, About School
 * and the older headline keys are kept. Visitors see the change once the
 * branding is published.
 */
export async function updateLandingPages(
  tx: TenantTx,
  rawInput: unknown,
): Promise<LandingPageEntry[]> {
  const { pages } = UpdateLandingPagesRequestSchema.parse(rawInput);
  const row = await getTenantBranding(tx);
  if (!row) throw new Error("BRANDING_NOT_FOUND");

  const kept = Object.fromEntries(
    Object.entries(asRecord(row.public_landing_copy_json)).filter(
      ([key]) => !isLandingPageSlug(key),
    ),
  );
  const next: Record<string, unknown> = { ...kept };
  for (const { slug, ...copy } of pages) next[slug] = copy;

  await upsertTenantBrandingDraft(tx, { publicLandingCopy: next });
  return pages;
}

/** The published extra pages' addresses, for the sitemap. */
export async function listPublishedLandingSlugs(tx: TenantTx): Promise<string[]> {
  const branding = await readRuntimeBrandingProjection(tx);
  return landingPagesOf(branding.publicLandingCopy).map((page) => page.slug);
}
