import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { adminParticipantListResponseSchema } from "../../../../../../server/trading-competitions/trading-competitions.schemas";
import { listParticipantsForAdmin } from "../../../../../../server/trading-competitions/trading-competitions.admin.service";
import { routeMetadata } from "./route.metadata";

/** Every entry with results, behaviour report and review notes. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof adminParticipantListResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.GET,
  params: uuidParamSchema,
  output: adminParticipantListResponseSchema,
  handler: async ({ tx, params }) => listParticipantsForAdmin(tx, params["id"]),
});
