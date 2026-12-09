import type { z } from "zod";
import { createTenantRoute, noBodySchema } from "@atlas/api";
import {
  tenantAdminMenuResponseSchema,
  updateTenantAdminMenuBodySchema,
} from "../../../../../server/tenant-settings/tenant-settings.contract";
import {
  readTenantAdminMenu,
  updateTenantAdminMenu,
} from "../../../../../server/tenant-settings/tenant-settings.service";
import { routeMetadata } from "./route.metadata";

type TenantAdminMenuResponse = z.output<typeof tenantAdminMenuResponseSchema>;
type UpdateTenantAdminMenuBody = z.output<typeof updateTenantAdminMenuBodySchema>;

export const GET = createTenantRoute<Record<string, never>, TenantAdminMenuResponse>({
  metadata: routeMetadata.GET,
  input: noBodySchema,
  output: tenantAdminMenuResponseSchema,
  handler: async ({ tx }) => {
    const result = await readTenantAdminMenu(tx);
    return { data: result };
  },
});

export const PUT = createTenantRoute<UpdateTenantAdminMenuBody, TenantAdminMenuResponse>({
  metadata: routeMetadata.PUT,
  body: updateTenantAdminMenuBodySchema,
  output: tenantAdminMenuResponseSchema,
  handler: async ({ tx, input }) => {
    const result = await updateTenantAdminMenu(tx, input.layout);
    return { data: result };
  },
});
