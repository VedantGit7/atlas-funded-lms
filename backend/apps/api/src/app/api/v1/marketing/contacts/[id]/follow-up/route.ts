import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { z as zod } from "zod";
import {
  contactFollowUpResponseSchema,
  updateContactFollowUpBodySchema,
} from "../../../../../../../server/marketing-forms/marketing-forms.schemas";
import { mutateMarketingFormsMetadata } from "../../../../../../../server/marketing-forms/marketing-forms.route-metadata";
import { updateContactFollowUp } from "../../../../../../../server/marketing-forms/marketing-forms.service";

const paramsSchema = zod.object({ id: zod.uuid() });

/** Mark a lead's call back as made (or open it again). */
export const POST = createTenantRoute<
  z.output<typeof updateContactFollowUpBodySchema>,
  z.output<typeof contactFollowUpResponseSchema>,
  typeof paramsSchema
>({
  metadata: mutateMarketingFormsMetadata,
  params: paramsSchema,
  body: updateContactFollowUpBodySchema,
  output: contactFollowUpResponseSchema,
  handler: async ({ tx, ctx, params, input }) =>
    updateContactFollowUp(tx, ctx, params["id"], input),
});
