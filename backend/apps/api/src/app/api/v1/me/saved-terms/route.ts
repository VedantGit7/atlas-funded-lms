import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  myBookmarksQuerySchema,
  mySavedTermsResponseSchema,
} from "../../../../../server/bookmarks/bookmarks.schemas";
import { listMySavedTerms } from "../../../../../server/bookmarks/glossary-bookmarks.service";
import { routeMetadata } from "./route.metadata";

/** The learner's saved glossary terms, newest first (competitor plan #9). */
export const GET = createTenantRoute<
  z.output<typeof myBookmarksQuerySchema>,
  z.output<typeof mySavedTermsResponseSchema>
>({
  metadata: routeMetadata,
  input: myBookmarksQuerySchema,
  output: mySavedTermsResponseSchema,
  handler: async ({ tx, ctx, input }) => listMySavedTerms(tx, ctx, input),
});
