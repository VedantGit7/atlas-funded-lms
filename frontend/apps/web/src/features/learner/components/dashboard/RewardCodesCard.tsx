"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Copy, Gift } from "lucide-react";
import type { MyRewardCoupon } from "@atlas/contracts/sales-coupons/reward-coupons.schemas";
import { formatDate } from "../../../../lib/format/academy-format";

function endsLabel(endsAt: string | null): string | null {
  if (!endsAt) return null;
  const date = new Date(endsAt);
  if (Number.isNaN(date.getTime())) return null;
  // The academy's zone and locale: the code ends at midnight where the academy is,
  // and the server and browser then render the same words.
  return `Until ${formatDate(date, { day: "numeric", month: "short" })}`;
}

function RewardCodeRow({ item }: { item: MyRewardCoupon }) {
  const [copied, setCopied] = useState(false);
  const ends = endsLabel(item.endsAt);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">
          {item.discount}
          <span className="font-normal text-muted-foreground"> · {item.name}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          {[item.anyCourse ? "Any course" : "Some courses", ends].filter(Boolean).join(", ")}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(item.code).then(() => {
            setCopied(true);
            window.setTimeout(() => {
              setCopied(false);
            }, 2000);
          });
        }}
        className="inline-flex items-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/5 px-3 py-1.5 font-mono text-sm font-semibold tracking-wide text-foreground transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]"
        aria-label={copied ? `Copied ${item.code}` : `Copy code ${item.code}`}
      >
        {item.code}
        {copied ? (
          <Check className="size-4 text-primary" aria-hidden />
        ) : (
          <Copy className="size-4 text-muted-foreground" aria-hidden />
        )}
      </button>
    </li>
  );
}

/**
 * Reward codes the academy gave this learner (competitor plan #16): each works
 * once, only on their account. Copy one and use it at checkout.
 */
export function RewardCodesCard({ items }: { items: MyRewardCoupon[] }) {
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="reward-codes-heading"
      className="rounded-2xl border border-border bg-card p-5 shadow-sm"
    >
      <div className="flex items-center gap-2">
        <Gift className="size-4 text-primary" aria-hidden />
        <h2 id="reward-codes-heading" className="text-base font-bold text-foreground">
          Your reward codes
        </h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Each works once, only on your account.{" "}
        <Link href="/courses" className="font-semibold text-primary hover:underline">
          Browse courses
        </Link>
      </p>
      <ul className="mt-4 divide-y divide-border">
        {items.map((item) => (
          <RewardCodeRow key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}
