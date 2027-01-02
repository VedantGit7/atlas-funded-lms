import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { whatsappNoticeSettingsResponseSchema } from "../../../../../../server/whatsapp/whatsapp-notices.schemas";
import { listWhatsappNoticeSettings } from "../../../../../../server/whatsapp/whatsapp-notices.service";
import { listWhatsappMetadata } from "../../../../../../server/whatsapp/whatsapp.route-metadata";

/** Which learner notices go by WhatsApp, with which template (competitor plan #16, #18). */
export const GET = createTenantRoute<
  undefined,
  z.output<typeof whatsappNoticeSettingsResponseSchema>
>({
  metadata: listWhatsappMetadata,
  output: whatsappNoticeSettingsResponseSchema,
  handler: async ({ tx, ctx }) => listWhatsappNoticeSettings(tx, ctx),
});
