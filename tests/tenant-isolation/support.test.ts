import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import {
  getMySupportConversation,
  listMySupportConversations,
  replyToMySupportConversation,
  startSupportConversation,
} from "../../backend/apps/api/src/server/support/support.service";
import { createTenantIsolationFixture, tenantCtx } from "./tenant-isolation-fixture";

/**
 * Learner support conversations (QA R2 H27): a member of one academy can't
 * see, list or reply to another academy's conversation, even with its id.
 * (A second member of the same academy is covered in
 * tests/integration/api/community-moderation-support-s113.test.ts.)
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

describeWithDb("support conversation tenant isolation", () => {
  it("keeps one academy's support conversation out of another's reach", async () => {
    const { tenantA, tenantB } = await createTenantIsolationFixture();
    const ctxA = tenantCtx(tenantA);
    const ctxB = tenantCtx(tenantB);

    const started = await withTenantTx(ctxA, (tx) =>
      startSupportConversation(tx, ctxA, { subject: "Billing", body: "I was charged twice." }),
    );
    const conversationId = started.data.id;

    await expect(
      withTenantTx(ctxB, (tx) => getMySupportConversation(tx, ctxB, conversationId)),
    ).rejects.toThrow(/Conversation not found/);
    await expect(
      withTenantTx(ctxB, (tx) =>
        replyToMySupportConversation(tx, ctxB, conversationId, { body: "Hello?" }),
      ),
    ).rejects.toThrow(/Conversation not found/);

    const listedB = await withTenantTx(ctxB, (tx) => listMySupportConversations(tx, ctxB));
    expect(listedB.data.items.map((item) => item.id)).not.toContain(conversationId);

    for (const table of ["messenger_conversations", "messenger_messages"] as const) {
      const rows = await withTenantTx(ctxB, (tx) =>
        tx.$queryRawUnsafe<Array<{ id: string }>>(
          `select id::text from ${table} where tenant_id = $1::uuid`,
          tenantA.tenantId,
        ),
      );
      expect(rows).toHaveLength(0);
    }

    // Tenant A still has exactly one message from its learner.
    const ownThread = await withTenantTx(ctxA, (tx) =>
      getMySupportConversation(tx, ctxA, conversationId),
    );
    expect(ownThread.data.messages).toHaveLength(1);
  });
});
