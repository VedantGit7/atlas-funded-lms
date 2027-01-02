import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { marketPreviewResponseSchema } from "../../../../../../server/trading-competitions/trading-competitions.schemas";
import { previewMarket } from "../../../../../../server/trading-competitions/trading-competitions.admin.service";
import { routeMetadata } from "./route.metadata";

/** The whole generated market in coarse candles, for checking the scenario plan. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof marketPreviewResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.GET,
  params: uuidParamSchema,
  output: marketPreviewResponseSchema,
  handler: async ({ tx, params }) => previewMarket(tx, params["id"]),
});
