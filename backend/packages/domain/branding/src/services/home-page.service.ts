import type { TenantTx } from "@atlas/db";
import { HomePageContentSchema, type HomePageContent } from "../schemas/home-page";
import { getTenantBranding, upsertTenantBrandingDraft } from "../repositories/branding.repository";
import {
  HOME_PAGE_COPY_KEY,
  resolveHomePageContent,
  resolvePublicLandingCopy,
} from "../utils/public-landing-projection";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * The home page's words as the admin last saved them (the draft, which may not
 * be published yet). Before anything is saved here, a headline, sub-headline or
 * main button written on the old Branding page is carried into the hero, so the
 * editor opens on the words visitors already see.
 */
export async function getHomePageContent(tx: TenantTx): Promise<HomePageContent> {
  const row = await getTenantBranding(tx);
  if (!row) throw new Error("BRANDING_NOT_FOUND");

  const copy = asRecord(row.public_landing_copy_json);
  const content = resolveHomePageContent(copy);
  if (copy[HOME_PAGE_COPY_KEY] !== undefined) return content;

  const legacy = resolvePublicLandingCopy(copy, "home") ?? {};
  return {
    ...content,
    hero: {
      ...content.hero,
      headline: legacy.headline?.trim() || null,
      subheadline: legacy.subheadline?.trim() || null,
      primaryLabel: legacy.primaryCta?.label.trim() || null,
      primaryHref: legacy.primaryCta?.href.trim() || null,
    },
  };
}

/**
 * Save the home page's words into the branding draft. Other keys in the landing
 * copy (About School, the old headline) are kept. Visitors see the change once
 * the branding is published.
 */
export async function updateHomePageContent(
  tx: TenantTx,
  rawInput: unknown,
): Promise<HomePageContent> {
  const content = HomePageContentSchema.parse(rawInput);
  const row = await getTenantBranding(tx);
  if (!row) throw new Error("BRANDING_NOT_FOUND");

  const mergedCopy = {
    ...asRecord(row.public_landing_copy_json),
    [HOME_PAGE_COPY_KEY]: content,
  };

  await upsertTenantBrandingDraft(tx, { publicLandingCopy: mergedCopy });
  return content;
}
