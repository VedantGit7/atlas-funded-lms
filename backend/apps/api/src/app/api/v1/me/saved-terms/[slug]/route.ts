import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  glossaryBookmarkParamsSchema,
  glossaryBookmarkResponseSchema,
} from "../../../../../../server/bookmarks/bookmarks.schemas";
import {
  getGlossaryBookmark,
  removeGlossaryBookmark,
  saveGlossaryBookmark,
} from "../../../../../../server/bookmarks/glossary-bookmarks.service";
import {
  deleteSavedTermRouteMetadata,
  getSavedTermRouteMetadata,
  putSavedTermRouteMetadata,
} from "./route.metadata";

const querySchema = z.object({}).strict();
const bodySchema = z.object({}).strict();
type SavedTermResponse = z.output<typeof glossaryBookmarkResponseSchema>;

/** Whether the learner saved this glossary term (competitor plan #9). */
export const GET = createTenantRoute<
  z.output<typeof querySchema>,
  SavedTermResponse,
  typeof glossaryBookmarkParamsSchema
>({
  metadata: getSavedTermRouteMetadata,
  params: glossaryBookmarkParamsSchema,
  input: querySchema,
  output: glossaryBookmarkResponseSchema,
  handler: async ({ tx, ctx, params }) => getGlossaryBookmark(tx, ctx, params["slug"]),
});

/** Saves the term. Saving it again changes nothing. */
export const PUT = createTenantRoute<
  z.output<typeof bodySchema>,
  SavedTermResponse,
  typeof glossaryBookmarkParamsSchema
>({
  metadata: putSavedTermRouteMetadata,
  params: glossaryBookmarkParamsSchema,
  body: bodySchema,
  output: glossaryBookmarkResponseSchema,
  handler: async ({ tx, ctx, params }) => saveGlossaryBookmark(tx, ctx, params["slug"]),
});

export const DELETE = createTenantRoute<
  Record<string, never>,
  SavedTermResponse,
  typeof glossaryBookmarkParamsSchema
>({
  metadata: deleteSavedTermRouteMetadata,
  params: glossaryBookmarkParamsSchema,
  output: glossaryBookmarkResponseSchema,
  handler: async ({ tx, ctx, params }) => removeGlossaryBookmark(tx, ctx, params["slug"]),
});
