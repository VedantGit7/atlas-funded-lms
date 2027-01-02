import type { z } from "zod";
import type { TenantTx } from "@atlas/db";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import type { automationActionRewardCouponSchema } from "../automation/automation.registry";
import { findCourseAuthProjection } from "../courses/courses.repository";
import { notifyLearners } from "../notifications/learner-notifications";
import { readTenantDefaultTimezone } from "../tenant-settings/tenant-settings.service";
import { randomCodeSuffix } from "./coupons.service";
import { salesCouponsRepository } from "./sales-coupons.repository";
import { myRewardCouponsResponseSchema } from "./reward-coupons.schemas";

/**
 * Reward codes of a learner's own (competitor plan #16). An automation gives
 * one, for example when a learner passes a test: a one-use coupon only that
 * learner can redeem, ending after some days, sent to them by email and in
 * their inbox. Checkout refuses it for anyone else.
 */

type RewardCouponAction = z.output<typeof automationActionRewardCouponSchema>;

const SYSTEM_ACTOR_MEMBERSHIP_ID = "00000000-0000-0000-0000-000000000000";
const DAY_MS = 24 * 60 * 60 * 1000;

/** "20% off", or "$15.00 off" for a fixed amount. */
export function describeRewardDiscount(args: {
  discountType: string;
  discountValue: number;
  currency: string;
  maxDiscountCents?: number | null;
}): string {
  if (args.discountType === "PERCENT") {
    const cap =
      args.maxDiscountCents != null
        ? ` (up to ${formatMoney(args.maxDiscountCents, args.currency)})`
        : "";
    return `${String(args.discountValue)}% off${cap}`;
  }
  return `${formatMoney(args.discountValue, args.currency)} off`;
}

function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

function formatDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

/** The wall-clock parts of an instant in a time zone. */
function zonedParts(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

/** How far the zone's clock is ahead of UTC at an instant, in milliseconds. */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(instant / 1000) * 1000;
}

/**
 * The code's end: 23:59:59 on the last day, `validDays` from now, in the
 * academy's time zone, so "until 16 Jan" means the whole of 16 January where
 * the academy is (a UTC end showed as the next morning in India).
 */
export function rewardCouponEndsAt(now: Date, validDays: number, timeZone = "UTC"): Date {
  const last = zonedParts(now.getTime() + validDays * DAY_MS, timeZone);
  const wallEnd = Date.UTC(last.year, last.month - 1, last.day, 23, 59, 59);
  let end = wallEnd - zoneOffsetMs(wallEnd, timeZone);
  // Across a daylight-saving change the offset at the end differs: settle on it.
  end = wallEnd - zoneOffsetMs(end, timeZone);
  return new Date(end);
}

export async function issuePersonalRewardCoupon(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  args: {
    action: RewardCouponAction;
    membershipId: string;
    /** One code per automation run, however often the event is replayed. */
    sourceKey: string;
    automationRuleId: string;
    sourceEventId: string;
  },
): Promise<{ couponId: string; issued: boolean }> {
  const existing = await salesCouponsRepository.findIdBySourceKey(tx, args.sourceKey);
  if (existing) return { couponId: existing, issued: false };

  const courseIds: string[] = [];
  for (const courseId of args.action.courseIds) {
    if (await findCourseAuthProjection({ tx, courseId })) courseIds.push(courseId);
  }
  if (args.action.courseIds.length > 0 && courseIds.length === 0) {
    throw new Error("None of the reward code's courses exist any more.");
  }

  const timeZone = await readTenantDefaultTimezone(tx);
  const endsAt = rewardCouponEndsAt(new Date(), args.action.validDays, timeZone);
  let code = "";
  for (let tries = 0; tries < 5 && !code; tries += 1) {
    const candidate = `${args.action.codePrefix}-${randomCodeSuffix(8)}`;
    if (!(await salesCouponsRepository.findByCode(tx, candidate))) code = candidate;
  }
  if (!code) throw new Error("Could not find a free reward code.");

  const couponId = await salesCouponsRepository.insertPersonal(tx, {
    code,
    name: args.action.name,
    discountType: args.action.discountType,
    discountValue: args.action.discountValue,
    maxDiscountCents: args.action.discountType === "PERCENT" ? args.action.maxDiscountCents : null,
    currency: args.action.currency,
    endsAt,
    appliesToAllCourses: courseIds.length === 0,
    createdByMembershipId: SYSTEM_ACTOR_MEMBERSHIP_ID,
    metadata: {
      personalMembershipId: args.membershipId,
      source: "automation",
      automationRuleId: args.automationRuleId,
      sourceEventId: args.sourceEventId,
      sourceKey: args.sourceKey,
    },
  });
  if (courseIds.length > 0) {
    await salesCouponsRepository.replaceCourses(tx, couponId, courseIds);
  }

  await notifyLearners(tx, ctx, {
    key: "learning.reward_coupon",
    occurrence: couponId,
    membershipIds: [args.membershipId],
    variables: {
      couponCode: code,
      discount: describeRewardDiscount(args.action),
      expiresOn: formatDay(endsAt, timeZone),
    },
    actionPath: "/courses",
  });

  return { couponId, issued: true };
}

/** The signed-in learner's reward codes they can still use. */
export async function listMyRewardCoupons(tx: TenantTx, ctx: ServiceCtx) {
  const rows = await salesCouponsRepository.listUsablePersonal(tx, ctx.actorMembershipId);
  return myRewardCouponsResponseSchema.parse({
    data: {
      items: rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        discount: describeRewardDiscount({
          discountType: row.discount_type,
          discountValue: row.discount_value,
          currency: row.currency,
          maxDiscountCents: row.max_discount_cents,
        }),
        endsAt: row.ends_at?.toISOString() ?? null,
        anyCourse: row.applies_to_all_courses,
      })),
    },
  });
}
