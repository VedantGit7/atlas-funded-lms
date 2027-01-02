import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  glossaryDeleteResponseSchema,
  glossaryTermBodySchema,
  glossaryTermResponseSchema,
} from "../../../../../server/glossary/glossary.schemas";
import {
  deleteGlossaryTerm,
  getGlossaryTerm,
  updateGlossaryTerm,
} from "../../../../../server/glossary/glossary.service";
import { deleteRouteMetadata, getRouteMetadata, putRouteMetadata } from "./route.metadata";

export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof glossaryTermResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: getRouteMetadata,
  params: uuidParamSchema,
  output: glossaryTermResponseSchema,
  handler: async ({ tx, params }) => getGlossaryTerm(tx, params["id"]),
});

export const PUT = createTenantRoute<
  z.output<typeof glossaryTermBodySchema>,
  z.output<typeof glossaryTermResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: putRouteMetadata,
  params: uuidParamSchema,
  body: glossaryTermBodySchema,
  output: glossaryTermResponseSchema,
  handler: async ({ tx, params, input }) => updateGlossaryTerm(tx, params["id"], input),
});

export const DELETE = createTenantRoute<
  Record<string, never>,
  z.output<typeof glossaryDeleteResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: deleteRouteMetadata,
  params: uuidParamSchema,
  output: glossaryDeleteResponseSchema,
  handler: async ({ tx, params }) => deleteGlossaryTerm(tx, params["id"]),
});
