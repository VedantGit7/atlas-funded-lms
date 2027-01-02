import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { reviewResultsReadMetadata } from "../../../../../../server/results-wall/results-wall.route-metadata";
import { proofLinkResponseSchema } from "../../../../../../server/results-wall/results-wall.schemas";
import { resultProofLink } from "../../../../../../server/results-wall/results-wall.service";

const paramsSchema = z.object({ id: z.uuid() });
const querySchema = z.object({}).strict();

/** Staff: a short-lived link to the private proof screenshot. */
export const GET = createTenantRoute<
  z.output<typeof querySchema>,
  z.output<typeof proofLinkResponseSchema>,
  typeof paramsSchema
>({
  metadata: reviewResultsReadMetadata,
  params: paramsSchema,
  input: querySchema,
  output: proofLinkResponseSchema,
  handler: async ({ tx, ctx, params }) => resultProofLink(tx, ctx, params["id"]),
});
