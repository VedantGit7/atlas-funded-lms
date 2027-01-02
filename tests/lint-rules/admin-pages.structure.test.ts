import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { listAdminScreenIds } from "../../frontend/apps/web/src/features/admin/admin-route-registry";

const webRoot = resolve(import.meta.dirname, "../../frontend/apps/web/src");

/**
 * Evidence that a screen actually branches on an authorization failure.
 *
 * Deliberately narrow. The original pattern was `/ServerApiError|401|403|denied|
 * not_found/` against `page.tsx` alone, which is satisfied by the string
 * `"denied"` appearing in `AdminPageGate`'s own state union — so it would pass
 * for every screen regardless of behaviour. Matching only on a rendered denied
 * state or an explicit status check is what makes the assertion mean something.
 */
const DENIAL_HANDLING =
  /state="denied"|state === "denied"|(?<!function )isAuthorizationDenied\(|ServerApiError/;

/** Files whose own contents must never satisfy the check for a screen. */
const GATE_COMPONENTS = new Set(["AdminPageGate.tsx", "PageGate.tsx"]);

/**
 * Comments must not count as evidence. `app/admin/notifications/page.tsx` used
 * to carry a comment asserting that denial was "handled client-side" when the
 * component it named did no such thing — and that comment was the only reason
 * the screen passed. A doc comment describing the mechanism is not the mechanism.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/**
 * Reads a page plus the local modules it imports, transitively, to `maxDepth`.
 *
 * Six screens delegate everything to a client panel, so the denial branch lives
 * two hops from `page.tsx` (page → panel → shared shell). Reading only the page
 * failed them while the coincidence above passed everything else.
 */
function readScreenSources(relativePath: string, maxDepth = 2): string {
  const seen = new Set<string>();
  const collected: string[] = [];

  function visit(absolutePath: string, depth: number): void {
    if (seen.has(absolutePath)) return;
    seen.add(absolutePath);

    const source = readFileSync(absolutePath, "utf8");
    if (!GATE_COMPONENTS.has(basename(absolutePath))) collected.push(stripComments(source));
    if (depth >= maxDepth) return;

    for (const match of source.matchAll(/from\s+"(\.[^"]+)"/g)) {
      const specifier = match[1];
      if (specifier === undefined) continue;

      const base = resolve(dirname(absolutePath), specifier);
      for (const candidate of [`${base}.tsx`, `${base}.ts`, `${base}/index.tsx`]) {
        if (existsSync(candidate)) {
          visit(candidate, depth + 1);
          break;
        }
      }
    }
  }

  visit(resolve(webRoot, relativePath), 0);
  return collected.join("\n");
}

const adminPages: Record<string, string> = {
  T1: "app/admin/page.tsx",
  T2: "app/admin/members/page.tsx",
  T3: "app/admin/members/[id]/page.tsx",
  T4: "app/admin/roles/page.tsx",
  T5: "app/admin/roles/[id]/page.tsx",
  T6: "app/admin/branding/page.tsx",
  T7: "app/admin/domains/page.tsx",
  T8: "app/admin/config/page.tsx",
  T9: "app/admin/feature-flags/page.tsx",
  T10: "app/admin/entitlements/page.tsx",
  T11: "app/admin/competency/page.tsx",
  T12: "app/admin/certificates/templates/page.tsx",
  T13: "app/admin/certificates/page.tsx",
  T14: "app/admin/gamification/page.tsx",
  T15: "app/admin/notifications/templates/page.tsx",
  T16: "app/admin/automation/page.tsx",
  T17: "app/admin/workflows/page.tsx",
  T18: "app/admin/locales/page.tsx",
  T19: "app/admin/extensions/page.tsx",
  T20: "app/admin/readiness-policy/page.tsx",
  T21: "app/admin/analytics/page.tsx",
  T22: "app/admin/audit/page.tsx",
  T23: "app/admin/exports/page.tsx",
  T24: "app/admin/deletion-requests/page.tsx",
  T25: "app/admin/review/page.tsx",
  T26: "app/admin/notifications/page.tsx",
  T27: "app/admin/settings/page.tsx",
  T28: "app/admin/billing/page.tsx",
  T29: "app/admin/timezones/page.tsx",
  T30: "app/admin/video-quality/page.tsx",
  T31: "app/admin/seo/page.tsx",
  T32: "app/admin/learner-billing/pricing-model/page.tsx",
  T33: "app/admin/learner-billing/home-currency/page.tsx",
  T34: "app/admin/learner-billing/payment-gateway/page.tsx",
  T35: "app/admin/learner-billing/gst/page.tsx",
  T36: "app/admin/learner-billing/learner-config/page.tsx",
  T37: "app/admin/learner-billing/invoice-config/page.tsx",
  T38: "app/admin/learner-billing/locations/page.tsx",
  T39: "app/admin/fast-checkout/page.tsx",
  T40: "app/admin/security/learner-email-verification/page.tsx",
  T41: "app/admin/security/admin-otp/page.tsx",
  T42: "app/admin/security/device-monitor/page.tsx",
  T43: "app/admin/channels/transactional-email/page.tsx",
  T44: "app/admin/channels/marketing-email/page.tsx",
  T45: "app/admin/channels/support-email/page.tsx",
  T46: "app/admin/trash/page.tsx",
  T47: "app/admin/trash/activity/page.tsx",
  T48: "app/admin/reports/page.tsx",
  T49: "app/admin/insights/page.tsx",
  T50: "app/admin/reports/[slug]/page.tsx",
  T51: "app/admin/insights/[slug]/page.tsx",
  T52: "app/admin/batches/page.tsx",
  T53: "app/admin/polls/page.tsx",
  T54: "app/admin/live-sessions/page.tsx",
  T55: "app/admin/custom-fields/page.tsx",
  T56: "app/admin/messenger/page.tsx",
  T57: "app/admin/devices/page.tsx",
  T58: "app/admin/manage/page.tsx",
  T59: "app/admin/sub-schools/page.tsx",
  T60: "app/admin/manage/[slug]/page.tsx",
  T61: "app/admin/sub-schools/[id]/page.tsx",
  T62: "app/admin/sub-schools/[id]/copy-product/page.tsx",
  T63: "app/admin/sub-schools/[id]/copy-product/course/page.tsx",
  T64: "app/admin/sub-schools/[id]/copy-product/mock-test/page.tsx",
  T65: "app/admin/sub-schools/[id]/copy-product/test-series/page.tsx",
  T66: "app/admin/marketing/page.tsx",
  T67: "app/admin/sales/page.tsx",
  T68: "app/admin/marketing/[slug]/page.tsx",
  T69: "app/admin/sales/[slug]/page.tsx",
  T70: "app/admin/marketing/messenger/push/page.tsx",
  T71: "app/admin/marketing/messenger/push/create/page.tsx",
  T72: "app/admin/marketing/messenger/push/[id]/page.tsx",
  T73: "app/admin/marketing/messenger/email/page.tsx",
  T74: "app/admin/marketing/messenger/email/create/page.tsx",
  T75: "app/admin/marketing/messenger/email/[id]/page.tsx",
  T76: "app/admin/marketing/messenger/system-email/page.tsx",
  T77: "app/admin/marketing/messenger/system-email/[key]/page.tsx",
  T78: "app/admin/marketing/messenger/announcements/page.tsx",
  T79: "app/admin/marketing/messenger/announcements/create/page.tsx",
  T80: "app/admin/marketing/messenger/whatsapp/page.tsx",
  T81: "app/admin/marketing/messenger/whatsapp/create/page.tsx",
  T82: "app/admin/marketing/messenger/whatsapp/[id]/page.tsx",
  T83: "app/admin/marketing/messenger/whatsapp/templates/page.tsx",
  T84: "app/admin/marketing/messenger/whatsapp/inbox/page.tsx",
  T85: "app/admin/marketing/workflows/create/page.tsx",
  T86: "app/admin/marketing/workflows/[id]/page.tsx",
  T87: "app/admin/marketing/forms/create/page.tsx",
  T88: "app/admin/marketing/forms/[id]/page.tsx",
  T89: "app/admin/marketing/forms/[id]/submissions/page.tsx",
  T90: "app/admin/marketing/forms/contacts/page.tsx",
  T91: "app/admin/marketing/cta/create/page.tsx",
  T92: "app/admin/marketing/cta/[id]/page.tsx",
  T93: "app/admin/marketing/promo-slider/create/page.tsx",
  T94: "app/admin/marketing/promo-slider/[id]/page.tsx",
  T95: "app/admin/marketing/events/create/page.tsx",
  T96: "app/admin/marketing/events/[id]/page.tsx",
  T97: "app/admin/marketing/newsfeed/create/page.tsx",
  T98: "app/admin/marketing/newsfeed/[id]/page.tsx",
  T99: "app/admin/sales/coupons/create/page.tsx",
  T100: "app/admin/sales/coupons/[id]/page.tsx",
  T101: "app/admin/admin-menu/page.tsx",
  T102: "app/admin/trading-competitions/page.tsx",
  T103: "app/admin/trading-competitions/new/page.tsx",
  T104: "app/admin/trading-competitions/[id]/page.tsx",
  T105: "app/admin/trading-competitions/[id]/edit/page.tsx",
  T106: "app/admin/results-wall/page.tsx",
};

describe("admin page authorization patterns", () => {
  for (const screenId of listAdminScreenIds()) {
    it(`${screenId} uses AdminPageGate and handles denied auth states`, () => {
      const relativePath = adminPages[screenId];
      expect(relativePath).toBeTruthy();
      if (!relativePath) {
        throw new Error(`Missing page mapping for ${screenId}`);
      }
      expect(existsSync(resolve(webRoot, relativePath))).toBe(true);
      expect(readFileSync(resolve(webRoot, relativePath), "utf8")).toContain("AdminPageGate");
      expect(readScreenSources(relativePath)).toMatch(DENIAL_HANDLING);
    });
  }

  it("admin layout mounts TenantAdminShell before page content", () => {
    const layout = readFileSync(resolve(webRoot, "app/admin/layout.tsx"), "utf8");
    expect(layout).toContain("TenantAdminShell");
  });

  it("T10 performs only GET entitlements", () => {
    const relativePath = adminPages.T10;
    if (!relativePath) {
      throw new Error("Missing T10 page mapping");
    }
    const source = readFileSync(resolve(webRoot, relativePath), "utf8");
    expect(source).toMatch(/GET.*\/api\/v1\/entitlements|get<.*>\("\/api\/v1\/entitlements"\)/);
    expect(source).not.toMatch(
      /\/api\/v1\/entitlements.*PUT|POST.*entitlements|DELETE.*entitlements/i,
    );
  });
});
