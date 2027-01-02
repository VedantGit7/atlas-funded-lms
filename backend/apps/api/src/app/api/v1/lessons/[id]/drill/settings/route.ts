import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  studioDrillReadMetadata,
  studioDrillWriteMetadata,
} from "../../../../../../../server/drills/drills.route-metadata";
import {
  saveDrillBodySchema,
  studioDrillResponseSchema,
} from "../../../../../../../server/drills/drills.schemas";
import { getStudioDrill, saveStudioDrill } from "../../../../../../../server/drills/drills.service";

/** Studio: the lesson's drill settings and how many learners passed (competitor plan #13). */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof studioDrillResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: studioDrillReadMetadata,
  params: uuidParamSchema,
  output: studioDrillResponseSchema,
  handler: async ({ tx, params }) => getStudioDrill(tx, params["id"]),
});

/** Studio: saves the drill and turns it on or off. */
export const PUT = createTenantRoute<
  z.output<typeof saveDrillBodySchema>,
  z.output<typeof studioDrillResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: studioDrillWriteMetadata,
  params: uuidParamSchema,
  body: saveDrillBodySchema,
  output: studioDrillResponseSchema,
  handler: async ({ tx, params, input }) => saveStudioDrill(tx, params["id"], input),
});
