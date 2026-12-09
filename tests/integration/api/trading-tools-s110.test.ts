import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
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
} from "../../../backend/apps/api/src/server/trading-tools/trading-tools.service";
import {
  MAX_HABITS,
  tradeJournalEntryBodySchema,
} from "../../../backend/apps/api/src/server/trading-tools/trading-tools.schemas";
import {
  createLessonEngineFixture,
  lessonTenantTx,
  type LessonEngineFixture,
} from "../../fixtures/lesson-engine-fixture";

/**
 * QA remediation S1.10 (decision D4): the trade journal and habit tracker a
 * learner keeps in their free account. Each learner sees only their own.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

function daysAgo(n: number): string {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function asMember(fixture: LessonEngineFixture, membershipId: string) {
  const ctx = lessonTenantTx(fixture, membershipId);
  return {
    ctx,
    run: <T>(fn: (tx: TenantTx) => Promise<T>) => withTenantTx(ctx, fn),
  };
}

const trade = (overrides: Record<string, unknown>) =>
  tradeJournalEntryBodySchema.parse({
    tradedOn: daysAgo(1),
    instrument: "NIFTY",
    direction: "long",
    ...overrides,
  });

describeWithDb("trading tools (S1.10)", () => {
  it("keeps a journal per learner, with a summary and pages", async () => {
    const academy = await createLessonEngineFixture();
    const learner = asMember(academy, academy.learnerMembershipId);
    const other = asMember(academy, academy.instructorMembershipId);

    const win = await learner.run((tx) =>
      addTradeJournalEntry(tx, learner.ctx, trade({ profitLoss: 250.5, followedPlan: true })),
    );
    await learner.run((tx) =>
      addTradeJournalEntry(
        tx,
        learner.ctx,
        trade({ tradedOn: daysAgo(2), profitLoss: -100, followedPlan: false }),
      ),
    );
    await learner.run((tx) =>
      addTradeJournalEntry(
        tx,
        learner.ctx,
        trade({ tradedOn: daysAgo(3), direction: "short", setup: "", notes: "  " }),
      ),
    );

    const first = await learner.run((tx) => listTradeJournal(tx, learner.ctx, { limit: 2 }));
    expect(first.data.items.map((item) => item.tradedOn)).toEqual([daysAgo(1), daysAgo(2)]);
    expect(first.data.summary).toEqual({
      trades: 3,
      wins: 1,
      losses: 1,
      netProfitLoss: 150.5,
      winRate: 0.5,
      planFollowedRate: 0.5,
    });
    expect(first.data.nextCursor).not.toBeNull();
    const second = await learner.run((tx) =>
      listTradeJournal(tx, learner.ctx, { limit: 2, cursor: first.data.nextCursor ?? "" }),
    );
    expect(second.data.items).toHaveLength(1);
    expect(second.data.items[0]).toMatchObject({ direction: "short", setup: null, notes: null });
    expect(second.data.nextCursor).toBeNull();

    // Another member of the same academy sees none of it and can't change it.
    const otherList = await other.run((tx) => listTradeJournal(tx, other.ctx, { limit: 50 }));
    expect(otherList.data.items).toHaveLength(0);
    expect(otherList.data.summary.trades).toBe(0);
    await expect(
      other.run((tx) => deleteTradeJournalEntry(tx, other.ctx, win.data.id)),
    ).rejects.toThrow(/Trade not found/);

    const edited = await learner.run((tx) =>
      updateTradeJournalEntry(tx, learner.ctx, win.data.id, trade({ profitLoss: 300 })),
    );
    expect(edited.data.profitLoss).toBe(300);
    await learner.run((tx) => deleteTradeJournalEntry(tx, learner.ctx, win.data.id));
    const after = await learner.run((tx) => listTradeJournal(tx, learner.ctx, { limit: 50 }));
    expect(after.data.summary.trades).toBe(2);

    await expect(
      learner.run((tx) => addTradeJournalEntry(tx, learner.ctx, trade({ tradedOn: daysAgo(-5) }))),
    ).rejects.toThrow(/isn't in the future/);
    await expect(
      learner.run((tx) => listTradeJournal(tx, learner.ctx, { limit: 5, cursor: "nonsense" })),
    ).rejects.toThrow(/out of date/);
  });

  it("tracks habits per learner: tick, untick, rename, limit, remove", async () => {
    const academy = await createLessonEngineFixture();
    const learner = asMember(academy, academy.learnerMembershipId);
    const other = asMember(academy, academy.instructorMembershipId);

    const habit = await learner.run((tx) =>
      addHabit(tx, learner.ctx, { name: "Journal every trade" }),
    );
    expect(habit.data).toMatchObject({ position: 0, checkedOn: [] });

    await learner.run((tx) =>
      setHabitCheckIn(tx, learner.ctx, habit.data.id, { date: daysAgo(1), checked: true }),
    );
    await learner.run((tx) =>
      setHabitCheckIn(tx, learner.ctx, habit.data.id, { date: daysAgo(0), checked: true }),
    );
    // Ticking twice keeps one tick.
    const ticked = await learner.run((tx) =>
      setHabitCheckIn(tx, learner.ctx, habit.data.id, { date: daysAgo(0), checked: true }),
    );
    expect(ticked.data.checkedOn).toEqual([daysAgo(0), daysAgo(1)]);
    const unticked = await learner.run((tx) =>
      setHabitCheckIn(tx, learner.ctx, habit.data.id, { date: daysAgo(1), checked: false }),
    );
    expect(unticked.data.checkedOn).toEqual([daysAgo(0)]);
    await expect(
      learner.run((tx) =>
        setHabitCheckIn(tx, learner.ctx, habit.data.id, { date: daysAgo(400), checked: true }),
      ),
    ).rejects.toThrow(/past year/);

    const renamed = await learner.run((tx) =>
      renameHabit(tx, learner.ctx, habit.data.id, { name: "Journal each trade" }),
    );
    expect(renamed.data.name).toBe("Journal each trade");

    await expect(
      other.run((tx) =>
        setHabitCheckIn(tx, other.ctx, habit.data.id, { date: daysAgo(0), checked: false }),
      ),
    ).rejects.toThrow(/Habit not found/);
    expect((await other.run((tx) => listHabits(tx, other.ctx))).data.items).toHaveLength(0);

    for (let i = 1; i < MAX_HABITS; i += 1) {
      await learner.run((tx) => addHabit(tx, learner.ctx, { name: `Habit ${String(i)}` }));
    }
    await expect(
      learner.run((tx) => addHabit(tx, learner.ctx, { name: "One too many" })),
    ).rejects.toThrow(/up to 12 habits/);

    const listed = await learner.run((tx) => listHabits(tx, learner.ctx));
    expect(listed.data.items).toHaveLength(MAX_HABITS);
    expect(listed.data.items[0]?.id).toBe(habit.data.id);

    await learner.run((tx) => deleteHabit(tx, learner.ctx, habit.data.id));
    await learner.run((tx) => addHabit(tx, learner.ctx, { name: "Room again" }));
  });
});
