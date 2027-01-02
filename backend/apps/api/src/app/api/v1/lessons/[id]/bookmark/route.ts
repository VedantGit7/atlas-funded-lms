import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  lessonBookmarkResponseSchema,
  saveBookmarkBodySchema,
} from "../../../../../../server/bookmarks/bookmarks.schemas";
import {
  getLessonBookmark,
  removeLessonBookmark,
  saveLessonBookmark,
} from "../../../../../../server/bookmarks/bookmarks.service";
import {
  deleteBookmarkRouteMetadata,
  getBookmarkRouteMetadata,
  putBookmarkRouteMetadata,
} from "./route.metadata";

const paramsSchema = z.object({ id: z.uuid() });
const querySchema = z.object({}).strict();
type BookmarkResponse = z.output<typeof lessonBookmarkResponseSchema>;

/** Whether the learner saved this lesson (competitor plan #9). */
export const GET = createTenantRoute<
  z.output<typeof querySchema>,
  BookmarkResponse,
  typeof paramsSchema
>({
  metadata: getBookmarkRouteMetadata,
  params: paramsSchema,
  input: querySchema,
  output: lessonBookmarkResponseSchema,
  handler: async ({ tx, ctx, params }) => getLessonBookmark(tx, ctx, params["id"]),
});

/** Saves the lesson, or changes its note. */
export const PUT = createTenantRoute<
  z.output<typeof saveBookmarkBodySchema>,
  BookmarkResponse,
  typeof paramsSchema
>({
  metadata: putBookmarkRouteMetadata,
  params: paramsSchema,
  body: saveBookmarkBodySchema,
  output: lessonBookmarkResponseSchema,
  handler: async ({ tx, ctx, params, input }) => saveLessonBookmark(tx, ctx, params["id"], input),
});

export const DELETE = createTenantRoute<
  Record<string, never>,
  BookmarkResponse,
  typeof paramsSchema
>({
  metadata: deleteBookmarkRouteMetadata,
  params: paramsSchema,
  output: lessonBookmarkResponseSchema,
  handler: async ({ tx, ctx, params }) => removeLessonBookmark(tx, ctx, params["id"]),
});
