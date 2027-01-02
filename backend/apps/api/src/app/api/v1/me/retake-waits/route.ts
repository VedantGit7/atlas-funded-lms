import { createTenantRoute } from "@atlas/api";
import {
  myRetakeWaitsResponseSchema,
  type MyRetakeWaitsResponse,
} from "../../../../../server/attempts/retake-waits.schemas";
import { listMyRetakeWaits } from "../../../../../server/attempts/retake-waits.service";
import { routeMetadata } from "./route.metadata";

export const GET = createTenantRoute<Record<string, never>, MyRetakeWaitsResponse>({
  metadata: routeMetadata,
  output: myRetakeWaitsResponseSchema,
  handler: async ({ tx, ctx }) => listMyRetakeWaits(tx, ctx),
});
