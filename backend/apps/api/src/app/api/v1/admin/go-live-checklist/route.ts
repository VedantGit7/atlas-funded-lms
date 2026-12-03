import type { z } from "zod";
import { createTenantRoute, noBodySchema } from "@atlas/api";
import { goLiveChecklistResponseSchema } from "../../../../../server/admin/go-live-checklist.contract";
import { getGoLiveChecklist } from "../../../../../server/admin/go-live-checklist.service";
import { getRouteMetadata } from "./route.metadata";

type GoLiveChecklistResponse = z.output<typeof goLiveChecklistResponseSchema>;

export const GET = createTenantRoute<Record<string, never>, GoLiveChecklistResponse>({
  metadata: getRouteMetadata,
  input: noBodySchema,
  output: goLiveChecklistResponseSchema,
  handler: async ({ tx }) => getGoLiveChecklist(tx),
});
