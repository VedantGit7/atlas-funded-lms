import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * QA remediation S0.3: the payment gateway form demanded a "User Id" that
 * neither Razorpay nor Stripe uses. The route now accepts a save with only the
 * key and the secret. This calls the real route handler with the JSON body the
 * admin screen sends.
 */

const tenantA = { tenantId: "018f0000-0000-7000-8000-000000000001" };
const adminMembershipId = "018f0000-0000-7000-8000-000000000010";
const gatewayId = "018f0000-0000-7000-8000-000000000020";

const {
  mockResolveTenant,
  mockRequireSessionUser,
  mockResolveSessionPrincipal,
  mockRequireActiveMembership,
  mockCan,
  mockEnforceEntitlement,
  mockConfigure,
  mockWithGlobalDb,
  mockWithTenantTx,
} = vi.hoisted(() => ({
  mockResolveTenant: vi.fn(),
  mockRequireSessionUser: vi.fn(),
  mockResolveSessionPrincipal: vi.fn(),
  mockRequireActiveMembership: vi.fn(),
  mockCan: vi.fn(),
  mockEnforceEntitlement: vi.fn(),
  mockConfigure: vi.fn(),
  mockWithGlobalDb: vi.fn((fn: (db: unknown) => unknown) => fn({ $queryRaw: vi.fn() })),
  mockWithTenantTx: vi.fn((_ctx: unknown, fn: (tx: unknown) => unknown) =>
    fn({
      // A successful idempotency claim, and the audit marker the (mocked)
      // services would have written; everything else returns no rows.
      $queryRaw: vi.fn((query: TemplateStringsArray) =>
        Promise.resolve(
          /INSERT INTO idempotency_records/i.test(query.join(" "))
            ? [{ id: "018f0000-0000-7000-8000-000000000030" }]
            : query.join(" ").includes("atlas.audit_written")
              ? [{ written: "on" }]
              : [],
        ),
      ),
      $queryRawUnsafe: vi.fn().mockResolvedValue([]),
      $executeRaw: vi.fn().mockResolvedValue(0),
      $executeRawUnsafe: vi.fn().mockResolvedValue(0),
    }),
  ),
}));

vi.mock("@atlas/tenancy", () => ({
  resolveTenantFromRecentLookup: () => null,
  resolveTenantFromRequest: (...args: unknown[]) => mockResolveTenant(...args),
}));

vi.mock("@atlas/api/session-user", () => ({
  requireSessionUser: (...args: unknown[]) => mockRequireSessionUser(...args),
  resolveSessionPrincipal: (...args: unknown[]) => mockResolveSessionPrincipal(...args),
}));

vi.mock("@atlas/membership", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    requireActiveMembership: (...args: unknown[]) => mockRequireActiveMembership(...args),
  };
});

vi.mock("@atlas/db/global-db", () => ({
  withGlobalDb: (fn: (db: unknown) => unknown) => mockWithGlobalDb(fn),
}));

vi.mock("@atlas/db/with-tenant-tx", () => ({
  withTenantTx: (ctx: unknown, fn: (tx: unknown) => unknown) => mockWithTenantTx(ctx, fn),
}));

vi.mock("@atlas/authorization", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    can: (...args: unknown[]) => mockCan(...args),
    enforceEntitlement: (...args: unknown[]) => mockEnforceEntitlement(...args),
  };
});

vi.mock("@atlas/domain-config/services/payment-gateway.service", () => ({
  configurePaymentGateway: (...args: unknown[]) => mockConfigure(...args),
  getPaymentGateway: vi.fn(),
}));

import { PUT as configureGatewayRoute } from "../../../backend/apps/api/src/app/api/v1/learner-billing/payment-gateways/[id]/route";

function putJson(body: unknown): NextRequest {
  return new NextRequest(
    `http://tenant-a.localhost/api/v1/learner-billing/payment-gateways/${gatewayId}`,
    {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        "idempotency-key": `gateway-config-${String(Math.random())}`,
      },
      body: JSON.stringify(body),
    },
  );
}

const savedGateway = {
  data: {
    id: gatewayId,
    gatewayKey: "razorpay",
    displayName: "Razorpay",
    userId: null,
    publishableKey: "rzp_test_key",
    billingLocationId: null,
    hasSecret: true,
    secretLast4: "cret",
    isDefault: true,
    isConfigured: true,
    isPublished: false,
    updatedAt: "2026-12-08T10:00:00.000Z",
  },
};

describe("payment gateway configuration route (S0.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveTenant.mockResolvedValue(tenantA);
    mockRequireSessionUser.mockResolvedValue({
      principalId: "principal-id",
      email: "admin@example.com",
      mfaEnabled: true,
      sessionAssuranceLevel: "aal2",
    });
    mockResolveSessionPrincipal.mockResolvedValue({ id: "principal-id" });
    mockRequireActiveMembership.mockResolvedValue({ membershipId: adminMembershipId });
    mockCan.mockResolvedValue({ allowed: true, permission: "config.update", reason: "ALLOWED" });
    mockEnforceEntitlement.mockResolvedValue(undefined);
    mockConfigure.mockResolvedValue(savedGateway);
  });

  it("saves the key and secret without an account name", async () => {
    const response = await configureGatewayRoute(
      putJson({ publishableKey: "rzp_test_key", secretKey: "rzp_test_secret", isDefault: true }),
      { params: Promise.resolve({ id: gatewayId }) },
    );

    expect(response.status).toBe(200);
    const input = mockConfigure.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(input).toMatchObject({ publishableKey: "rzp_test_key", isDefault: true });
    expect(input["userId"]).toBeUndefined();
  });

  it("still passes an account name through when one is given", async () => {
    const response = await configureGatewayRoute(
      putJson({
        userId: "Academy Razorpay",
        publishableKey: "rzp_test_key",
        isDefault: false,
      }),
      { params: Promise.resolve({ id: gatewayId }) },
    );

    expect(response.status).toBe(200);
    expect(mockConfigure.mock.calls[0]?.[2]).toMatchObject({ userId: "Academy Razorpay" });
  });

  it("still refuses a save without the key", async () => {
    const response = await configureGatewayRoute(
      putJson({ secretKey: "rzp_test_secret", isDefault: false }),
      { params: Promise.resolve({ id: gatewayId }) },
    );

    expect(response.status).toBe(400);
    expect(mockConfigure).not.toHaveBeenCalled();
  });
});
