import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  goLiveChecklistResponseSchema,
  goLiveItemParamsSchema,
  goLiveSkipBodySchema,
  type GoLiveSkipBody,
} from "../../../../../../server/admin/go-live-checklist.contract";
import { setGoLiveItemSkipped } from "../../../../../../server/admin/go-live-checklist.service";
import { putRouteMetadata } from "./route.metadata";

type GoLiveChecklistResponse = z.output<typeof goLiveChecklistResponseSchema>;

export const PUT = createTenantRoute<
  GoLiveSkipBody,
  GoLiveChecklistResponse,
  typeof goLiveItemParamsSchema
>({
  metadata: putRouteMetadata,
  params: goLiveItemParamsSchema,
  body: goLiveSkipBodySchema,
  output: goLiveChecklistResponseSchema,
  handler: async ({ tx, ctx, params, input }) =>
    setGoLiveItemSkipped(tx, ctx, params.key, input.skipped),
});
