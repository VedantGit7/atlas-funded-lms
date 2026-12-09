import { serverApi } from "../server-api";

/**
 * Account settings tabs for learner programs the academy has switched off
 * (QA S2.1, review 1 M37): Wallet, Invite & Earn and Affiliate show only while
 * their program is on, and Subscription stays out of the menu while learner
 * subscriptions are parked (owner decision D3). A program whose state can't be
 * read is treated as off, so nobody lands on a page that only says it is off.
 */
const PROGRAM_TABS = [
  { href: "/profile/wallet", path: "/api/v1/me/wallet" },
  { href: "/profile/referral", path: "/api/v1/me/referral" },
  { href: "/profile/affiliate", path: "/api/v1/me/affiliate" },
] as const;

export const ALWAYS_HIDDEN_ACCOUNT_TABS = ["/profile/subscription"] as const;

async function programEnabled(path: string): Promise<boolean> {
  try {
    const response = await serverApi.get<{ data: { enabled?: boolean } }>(path);
    return response.data.enabled === true;
  } catch {
    return false;
  }
}

export async function loadHiddenAccountTabs(): Promise<string[]> {
  const states = await Promise.all(PROGRAM_TABS.map((tab) => programEnabled(tab.path)));
  return [
    ...PROGRAM_TABS.filter((_, index) => !states[index]).map((tab) => tab.href),
    ...ALWAYS_HIDDEN_ACCOUNT_TABS,
  ];
}
