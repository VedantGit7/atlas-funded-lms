import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  updateWhatsappOptInBodySchema,
  whatsappOptInResponseSchema,
} from "../../../../../server/whatsapp/whatsapp-notices.schemas";
import {
  getMyWhatsappOptIn,
  updateMyWhatsappOptIn,
} from "../../../../../server/whatsapp/whatsapp-notices.service";
import { getWhatsappOptInRouteMetadata, putWhatsappOptInRouteMetadata } from "./route.metadata";

type OptInResponse = z.output<typeof whatsappOptInResponseSchema>;

/** Whether the learner gets notices on WhatsApp (competitor plan #16, #18). */
export const GET = createTenantRoute<undefined, OptInResponse>({
  metadata: getWhatsappOptInRouteMetadata,
  output: whatsappOptInResponseSchema,
  handler: async ({ tx, ctx }) => getMyWhatsappOptIn(tx, ctx),
});

/** Agrees to WhatsApp notices on a number, or stops them. */
export const PUT = createTenantRoute<z.output<typeof updateWhatsappOptInBodySchema>, OptInResponse>(
  {
    metadata: putWhatsappOptInRouteMetadata,
    body: updateWhatsappOptInBodySchema,
    output: whatsappOptInResponseSchema,
    handler: async ({ tx, ctx, input }) => updateMyWhatsappOptIn(tx, ctx, input),
  },
);
