import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  manageReviewsListResponseSchema,
  manageReviewsQuerySchema,
} from "../../../../../server/manage/manage-reviews.schemas";
import { listManageReviewsMetadata } from "../../../../../server/manage/manage-reviews.route-metadata";
import { listManageReviews } from "../../../../../server/manage/manage-reviews.service";

// D8 (8 Dec): the academy no longer adds its own reviews, so there is no POST.
export const GET = createTenantRoute<
  z.output<typeof manageReviewsQuerySchema>,
  z.output<typeof manageReviewsListResponseSchema>
>({
  metadata: listManageReviewsMetadata,
  input: manageReviewsQuerySchema,
  output: manageReviewsListResponseSchema,
  handler: async ({ tx, ctx, input }) => listManageReviews(tx, ctx, input),
});
