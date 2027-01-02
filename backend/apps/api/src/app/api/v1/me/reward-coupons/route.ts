import { createTenantRoute } from "@atlas/api";
import {
  myRewardCouponsResponseSchema,
  type MyRewardCouponsResponse,
} from "../../../../../server/sales-coupons/reward-coupons.schemas";
import { listMyRewardCoupons } from "../../../../../server/sales-coupons/reward-coupons.service";
import { routeMetadata } from "./route.metadata";

export const GET = createTenantRoute<Record<string, never>, MyRewardCouponsResponse>({
  metadata: routeMetadata,
  output: myRewardCouponsResponseSchema,
  handler: async ({ tx, ctx }) => listMyRewardCoupons(tx, ctx),
});
