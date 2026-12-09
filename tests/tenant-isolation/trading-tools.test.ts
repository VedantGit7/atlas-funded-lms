import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import {
  addHabit,
  addTradeJournalEntry,
  deleteHabit,
  deleteTradeJournalEntry,
  listHabits,
  listTradeJournal,
  renameHabit,
  setHabitCheckIn,
  updateTradeJournalEntry,
} from "../../backend/apps/api/src/server/trading-tools/trading-tools.service";
import { tradeJournalEntryBodySchema } from "../../backend/apps/api/src/server/trading-tools/trading-tools.schemas";
import { createTenantIsolationFixture, tenantCtx } from "./tenant-isolation-fixture";

/**
 * The free trading tools (QA review 1 D4, migration 137): a member of one
 * academy can't read, change or delete another academy's journal entries or
 * habits, even with their ids. (Two learners of one academy are covered in
 * tests/integration/api/trading-tools-s110.test.ts.)
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const today = new Date().toISOString().slice(0, 10);

describeWithDb("trading tools tenant isolation", () => {
  it("keeps one academy's journal and habits out of another's reach", async () => {
    const { tenantA, tenantB } = await createTenantIsolationFixture();
    const ctxA = tenantCtx(tenantA);
    const ctxB = tenantCtx(tenantB);
    const trade = tradeJournalEntryBodySchema.parse({
      tradedOn: today,
      instrument: "EURUSD",
      direction: "long",
      profitLoss: 120,
    });

    const entry = await withTenantTx(ctxA, (tx) => addTradeJournalEntry(tx, ctxA, trade));
    const habit = await withTenantTx(ctxA, (tx) => addHabit(tx, ctxA, { name: "Set a stop loss" }));

    await expect(
      withTenantTx(ctxB, (tx) => updateTradeJournalEntry(tx, ctxB, entry.data.id, trade)),
    ).rejects.toThrow(/Trade not found/);
    await expect(
      withTenantTx(ctxB, (tx) => deleteTradeJournalEntry(tx, ctxB, entry.data.id)),
    ).rejects.toThrow(/Trade not found/);
    await expect(
      withTenantTx(ctxB, (tx) => renameHabit(tx, ctxB, habit.data.id, { name: "Mine now" })),
    ).rejects.toThrow(/Habit not found/);
    await expect(
      withTenantTx(ctxB, (tx) =>
        setHabitCheckIn(tx, ctxB, habit.data.id, { date: today, checked: true }),
      ),
    ).rejects.toThrow(/Habit not found/);
    await expect(withTenantTx(ctxB, (tx) => deleteHabit(tx, ctxB, habit.data.id))).rejects.toThrow(
      /Habit not found/,
    );

    const journalB = await withTenantTx(ctxB, (tx) => listTradeJournal(tx, ctxB, { limit: 50 }));
    expect(journalB.data.items.map((item) => item.id)).not.toContain(entry.data.id);
    const habitsB = await withTenantTx(ctxB, (tx) => listHabits(tx, ctxB));
    expect(habitsB.data.items.map((item) => item.id)).not.toContain(habit.data.id);

    for (const table of ["trade_journal_entries", "learner_habits"] as const) {
      const rows = await withTenantTx(ctxB, (tx) =>
        tx.$queryRawUnsafe<Array<{ id: string }>>(
          `select id::text from ${table} where tenant_id = $1::uuid`,
          tenantA.tenantId,
        ),
      );
      expect(rows, table).toHaveLength(0);
    }

    // Tenant A's own rows are untouched.
    const journalA = await withTenantTx(ctxA, (tx) => listTradeJournal(tx, ctxA, { limit: 50 }));
    expect(journalA.data.items.map((item) => item.id)).toEqual([entry.data.id]);
    const habitsA = await withTenantTx(ctxA, (tx) => listHabits(tx, ctxA));
    expect(habitsA.data.items).toMatchObject([{ id: habit.data.id, name: "Set a stop loss" }]);
  });
});
