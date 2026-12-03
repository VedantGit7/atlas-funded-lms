import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { duplicateModule } from "../../../../../../server/courses/course-copy.service";
import {
  duplicateModuleBodySchema,
  duplicateModuleResponseSchema,
} from "../../../../../../server/courses/course-copy.schemas";
import { postRouteMetadata } from "./route.metadata";

export const POST = createTenantRoute<
  z.output<typeof duplicateModuleBodySchema>,
  z.output<typeof duplicateModuleResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: postRouteMetadata,
  params: uuidParamSchema,
  body: duplicateModuleBodySchema,
  output: duplicateModuleResponseSchema,
  handler: async ({ tx, ctx, params }) => {
    const moduleId = params["id"];
    if (!moduleId) throw new Error("Missing module id");
    return await duplicateModule(tx, ctx, moduleId);
  },
});
