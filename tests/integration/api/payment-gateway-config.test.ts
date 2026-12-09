import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withTenantTx } from "@atlas/db";
import {
  addPaymentGateway,
  configurePaymentGateway,
} from "@atlas/domain-config/services/payment-gateway.service";
import {
  createTenantIsolationFixture,
  tenantCtx,
  type IsolationTenantFixture,
} from "../../tenant-isolation/tenant-isolation-fixture";

/**
 * QA remediation S0.3: Razorpay and Stripe need only the key and the secret.
 * The "User Id" the form used to demand is now an optional account name, and a
 * gateway with a key and a secret counts as configured without it.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const run = <T>(tenant: IsolationTenantFixture, fn: Parameters<typeof withTenantTx<T>>[1]) =>
  withTenantTx(tenantCtx(tenant), fn);

describeWithDb("payment gateway configuration (database)", () => {
  beforeEach(() => {
    vi.stubEnv("LEARNER_BILLING_ENC_KEY", Buffer.alloc(32, 7).toString("base64"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("counts a gateway with a key and a secret as configured, no account name needed", async () => {
    const { tenantA } = await createTenantIsolationFixture();
    const added = await run(tenantA, (tx) => addPaymentGateway(tx, "razorpay"));

    const saved = await run(tenantA, (tx) =>
      configurePaymentGateway(tx, added.data.id, {
        publishableKey: "rzp_test_key",
        secretKey: "rzp_test_secret_value",
        isDefault: true,
      }),
    );

    expect(saved.data.isConfigured).toBe(true);
    expect(saved.data.userId).toBeNull();
    expect(saved.data.hasSecret).toBe(true);
    expect(saved.data.secretLast4).toBe("alue");
  });

  it("keeps the account name when one is given, and clears it when it's removed", async () => {
    const { tenantA } = await createTenantIsolationFixture();
    const added = await run(tenantA, (tx) => addPaymentGateway(tx, "razorpay"));

    const named = await run(tenantA, (tx) =>
      configurePaymentGateway(tx, added.data.id, {
        userId: "Academy Razorpay",
        publishableKey: "rzp_test_key",
        secretKey: "rzp_test_secret_value",
        isDefault: false,
      }),
    );
    expect(named.data.userId).toBe("Academy Razorpay");

    // Saving again without the secret keeps it; without the name clears it.
    const cleared = await run(tenantA, (tx) =>
      configurePaymentGateway(tx, added.data.id, {
        publishableKey: "rzp_test_key",
        isDefault: false,
      }),
    );
    expect(cleared.data.userId).toBeNull();
    expect(cleared.data.isConfigured).toBe(true);
  });

  it("is not configured without a secret", async () => {
    const { tenantA } = await createTenantIsolationFixture();
    const added = await run(tenantA, (tx) => addPaymentGateway(tx, "razorpay"));

    const saved = await run(tenantA, (tx) =>
      configurePaymentGateway(tx, added.data.id, {
        publishableKey: "rzp_test_key",
        isDefault: false,
      }),
    );

    expect(saved.data.isConfigured).toBe(false);
  });
});
