import { z } from "zod";

/** A learner's own reward code (competitor plan #16), as their dashboard shows it. */
export const myRewardCouponSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  discount: z.string(),
  endsAt: z.string().nullable(),
  /** False when the code works only on some courses. */
  anyCourse: z.boolean(),
});

export const myRewardCouponsResponseSchema = z.object({
  data: z.object({ items: z.array(myRewardCouponSchema) }),
});

export type MyRewardCoupon = z.infer<typeof myRewardCouponSchema>;
export type MyRewardCouponsResponse = z.infer<typeof myRewardCouponsResponseSchema>;
