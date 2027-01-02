import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  glossaryListQuerySchema,
  glossaryListResponseSchema,
  glossaryTermBodySchema,
  glossaryTermResponseSchema,
} from "../../../../server/glossary/glossary.schemas";
import {
  createGlossaryTerm,
  listGlossaryTerms,
} from "../../../../server/glossary/glossary.service";
import { getRouteMetadata, postRouteMetadata } from "./route.metadata";

/** Studio › Glossary: every term, drafts included. */
export const GET = createTenantRoute<
  z.output<typeof glossaryListQuerySchema>,
  z.output<typeof glossaryListResponseSchema>
>({
  metadata: getRouteMetadata,
  input: glossaryListQuerySchema,
  output: glossaryListResponseSchema,
  handler: async ({ tx, input }) => listGlossaryTerms(tx, input),
});

export const POST = createTenantRoute<
  z.output<typeof glossaryTermBodySchema>,
  z.output<typeof glossaryTermResponseSchema>
>({
  metadata: postRouteMetadata,
  body: glossaryTermBodySchema,
  output: glossaryTermResponseSchema,
  handler: async ({ tx, input }) => createGlossaryTerm(tx, input),
});
