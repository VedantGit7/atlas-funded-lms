import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  myBookmarksQuerySchema,
  myBookmarksResponseSchema,
} from "../../../../../server/bookmarks/bookmarks.schemas";
import { listMyBookmarks } from "../../../../../server/bookmarks/bookmarks.service";
import { routeMetadata } from "./route.metadata";

/** The learner's saved lessons, newest first (competitor plan #9). */
export const GET = createTenantRoute<
  z.output<typeof myBookmarksQuerySchema>,
  z.output<typeof myBookmarksResponseSchema>
>({
  metadata: routeMetadata,
  input: myBookmarksQuerySchema,
  output: myBookmarksResponseSchema,
  handler: async ({ tx, ctx, input }) => listMyBookmarks(tx, ctx, input),
});
