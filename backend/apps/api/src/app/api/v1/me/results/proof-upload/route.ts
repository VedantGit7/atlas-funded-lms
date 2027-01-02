import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { SignedUploadResponseSchema } from "@atlas/storage/schemas/asset-reference";
import { writeMyResultsMetadata } from "../../../../../../server/results-wall/results-wall.route-metadata";
import { proofUploadBodySchema } from "../../../../../../server/results-wall/results-wall.schemas";
import { createResultProofUpload } from "../../../../../../server/results-wall/results-wall.service";

/** An upload for a private proof screenshot (competitor plan #17). */
export const POST = createTenantRoute<
  z.output<typeof proofUploadBodySchema>,
  z.output<typeof SignedUploadResponseSchema>
>({
  metadata: writeMyResultsMetadata,
  body: proofUploadBodySchema,
  output: SignedUploadResponseSchema,
  handler: async ({ tx, ctx, input }) => createResultProofUpload(tx, ctx, input),
});
