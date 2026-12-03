import { z } from "zod";

/**
 * The go-live checklist on the admin dashboard (QA review 1 section 6.1;
 * review 2 section 4.4 "Setup gaps"; S3.8): every setting an academy needs
 * before it opens to learners, each read live, with a link to where it's set.
 * Both reviews found academies on UTC, with no currency, gateway, email
 * sender, logo or school details, and nothing anywhere said so.
 */

export const GO_LIVE_ITEM_KEYS = [
  "academy_details",
  "logo",
  "time_zone",
  "domain",
  "home_currency",
  "pricing_model",
  "payment_gateway",
  "invoice",
  "email_sender",
  "seo",
  "legal",
  "courses_live",
] as const;

export type GoLiveItemKey = (typeof GO_LIVE_ITEM_KEYS)[number];

export const GO_LIVE_GROUPS = [
  { key: "academy", title: "Your academy" },
  { key: "payments", title: "Payments" },
  { key: "email", title: "Email" },
  { key: "found", title: "Being found" },
] as const;

export type GoLiveGroupKey = (typeof GO_LIVE_GROUPS)[number]["key"];

/**
 * - `done`: set up.
 * - `todo`: needs doing before learners arrive.
 * - `not_needed`: doesn't apply (a free academy needs no payment gateway).
 * - `skipped`: the academy chose to leave it.
 */
export const GO_LIVE_STATUSES = ["done", "todo", "not_needed", "skipped"] as const;
export type GoLiveStatus = (typeof GO_LIVE_STATUSES)[number];

export const goLiveItemSchema = z.object({
  key: z.enum(GO_LIVE_ITEM_KEYS),
  group: z.enum(["academy", "payments", "email", "found"]),
  title: z.string(),
  status: z.enum(GO_LIVE_STATUSES),
  /** What's set now, or what's missing, in a sentence. */
  detail: z.string(),
  /** Where to set it; null when it isn't set in the admin (legal pages). */
  href: z.string().nullable(),
  actionLabel: z.string().nullable(),
  /** False for the few items that can't be left out. */
  canSkip: z.boolean(),
});

export type GoLiveItem = z.infer<typeof goLiveItemSchema>;

export const goLiveChecklistResponseSchema = z.object({
  data: z.object({
    items: z.array(goLiveItemSchema),
    /** Items done, skipped or not needed. */
    completed: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
});

export type GoLiveChecklistResponse = z.infer<typeof goLiveChecklistResponseSchema>;

export const goLiveSkipBodySchema = z.object({ skipped: z.boolean() }).strict();
export type GoLiveSkipBody = z.infer<typeof goLiveSkipBodySchema>;

export const goLiveItemParamsSchema = z.object({ key: z.enum(GO_LIVE_ITEM_KEYS) }).strict();

/** Items done, skipped or not needed. */
export function countCompleted(items: ReadonlyArray<{ status: GoLiveStatus }>): number {
  return items.filter((item) => item.status !== "todo").length;
}

/** Addresses that only work for the team building the academy. */
export function isDevelopmentHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === "localhost" ||
    /\.(localhost|local|test|internal|example)$/.test(host) ||
    /(^|\.)vercel\.app$/.test(host) ||
    /(^|\.)ngrok(-free)?\.(app|io|dev)$/.test(host) ||
    /(^|\.)trycloudflare\.com$/.test(host) ||
    /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(host)
  );
}
