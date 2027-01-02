import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  updateWhatsappNoticeSettingBodySchema,
  whatsappNoticeKeyParamsSchema,
  whatsappNoticeSettingResponseSchema,
} from "../../../../../../../server/whatsapp/whatsapp-notices.schemas";
import { updateWhatsappNoticeSetting } from "../../../../../../../server/whatsapp/whatsapp-notices.service";
import { mutateWhatsappMetadata } from "../../../../../../../server/whatsapp/whatsapp.route-metadata";

/** Turns one notice's WhatsApp copy on or off, with its template and fill-in values. */
export const PUT = createTenantRoute<
  z.output<typeof updateWhatsappNoticeSettingBodySchema>,
  z.output<typeof whatsappNoticeSettingResponseSchema>,
  typeof whatsappNoticeKeyParamsSchema
>({
  metadata: mutateWhatsappMetadata,
  params: whatsappNoticeKeyParamsSchema,
  body: updateWhatsappNoticeSettingBodySchema,
  output: whatsappNoticeSettingResponseSchema,
  handler: async ({ tx, ctx, params, input }) =>
    updateWhatsappNoticeSetting(tx, ctx, params["key"], input),
});
