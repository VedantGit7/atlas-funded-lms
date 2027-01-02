import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import {
  deleteGlossaryTerm,
  getGlossaryTerm,
  listGlossaryTerms,
  updateGlossaryTerm,
} from "../../backend/apps/api/src/server/glossary/glossary.service";
import { createTenantIsolationFixture, tenantCtx } from "./tenant-isolation-fixture";

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

/**
 * Glossary terms (competitor plan #3) belong to one academy: another
 * academy's staff can neither read, change nor delete them by id, and can't
 * create one under another academy's id.
 */
describeWithDb("glossary tenant isolation", () => {
  async function seedTerm(fixture: Awaited<ReturnType<typeof createTenantIsolationFixture>>) {
    const id = randomUUID();
    const slug = `isolation-${id.slice(0, 8)}`;
    await withTenantTx(tenantCtx(fixture.tenantB), async (tx) => {
      await tx.$executeRaw`
        insert into glossary_terms (id, tenant_id, slug, term, short_definition, status)
        values (${id}::uuid, ${fixture.tenantB.tenantId}::uuid, ${slug}, ${`Term ${slug}`},
          'A sentinel term for the isolation test.', 'PUBLISHED')
      `;
    });
    return { id, slug };
  }

  it("does not read another academy's term", async () => {
    const fixture = await createTenantIsolationFixture();
    const term = await seedTerm(fixture);
    await expect(
      withTenantTx(tenantCtx(fixture.tenantA), (tx) => getGlossaryTerm(tx, term.id)),
    ).rejects.toMatchObject({ status: 404 });
    const list = await withTenantTx(tenantCtx(fixture.tenantA), (tx) =>
      listGlossaryTerms(tx, { q: term.slug }),
    );
    expect(list.data.items.map((item) => item.id)).not.toContain(term.id);
  });

  it("does not change or delete another academy's term", async () => {
    const fixture = await createTenantIsolationFixture();
    const term = await seedTerm(fixture);
    await expect(
      withTenantTx(tenantCtx(fixture.tenantA), (tx) =>
        updateGlossaryTerm(tx, term.id, {
          term: "Changed",
          shortDefinition: "Changed by another academy.",
          status: "DRAFT",
        }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      withTenantTx(tenantCtx(fixture.tenantA), (tx) => deleteGlossaryTerm(tx, term.id)),
    ).rejects.toMatchObject({ status: 404 });
    const still = await withTenantTx(tenantCtx(fixture.tenantB), (tx) =>
      getGlossaryTerm(tx, term.id),
    );
    expect(still.data.term).toBe(`Term ${term.slug}`);
  });

  it("refuses a term written under another academy's id", async () => {
    const fixture = await createTenantIsolationFixture();
    await expect(
      withTenantTx(tenantCtx(fixture.tenantA), async (tx) => {
        await tx.$executeRaw`
          insert into glossary_terms (id, tenant_id, slug, term, short_definition)
          values (${randomUUID()}::uuid, ${fixture.tenantB.tenantId}::uuid, 'cross-tenant',
            'Cross tenant', 'Should not be written.')
        `;
      }),
    ).rejects.toThrow();
  });
});
