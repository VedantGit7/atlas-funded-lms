import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import {
  tradingToolsRepository as repository,
  type HabitRow,
  type JournalCursor,
  type TradeJournalRow,
} from "./trading-tools.repository";
import {
  MAX_HABITS,
  type Habit,
  type HabitBody,
  type HabitCheckInBody,
  type TradeJournalEntry,
  type TradeJournalEntryBody,
  type TradeJournalListQuery,
  type TradeJournalSummary,
} from "./trading-tools.schemas";

/**
 * The trade journal and habit tracker a learner keeps in their free account
 * (QA review 1 decision D4). A learner only ever reads and changes their own
 * rows: another learner's trade or habit is "not found".
 */

type MemberCtx = { tenantId: string; actorMembershipId: string };

function notFound(what: "trade" | "habit"): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: what === "trade" ? "Trade not found." : "Habit not found.",
  });
}

function invalid(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

function toEntry(row: TradeJournalRow): TradeJournalEntry {
  return {
    id: row.id,
    tradedOn: row.traded_on,
    instrument: row.instrument,
    direction: row.direction,
    entryPrice: row.entry_price,
    exitPrice: row.exit_price,
    quantity: row.quantity,
    profitLoss: row.profit_loss,
    setup: row.setup,
    notes: row.notes,
    followedPlan: row.followed_plan,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function toHabit(row: HabitRow): Habit {
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    checkedOn: row.checked_on,
    createdAt: row.created_at.toISOString(),
  };
}

function encodeCursor(row: TradeJournalRow): string {
  const cursor: JournalCursor = {
    tradedOn: row.traded_on,
    createdAt: row.created_at.toISOString(),
    id: row.id,
  };
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeCursor(value: string | undefined): JournalCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      "tradedOn" in parsed &&
      "createdAt" in parsed &&
      "id" in parsed &&
      typeof parsed.tradedOn === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(parsed.tradedOn) &&
      typeof parsed.createdAt === "string" &&
      !Number.isNaN(Date.parse(parsed.createdAt)) &&
      typeof parsed.id === "string" &&
      /^[0-9a-f-]{36}$/i.test(parsed.id)
    ) {
      return { tradedOn: parsed.tradedOn, createdAt: parsed.createdAt, id: parsed.id };
    }
  } catch {
    // Falls through to the error below.
  }
  throw invalid("That page of the journal is out of date. Open the journal again.");
}

/** A trade can't be dated more than a day ahead (time zones) or before 2000. */
function assertTradeDay(day: string): void {
  const tomorrow = new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (day > tomorrow || day < "2000-01-01") {
    throw invalid("Choose a day that isn't in the future.");
  }
}

export async function listTradeJournal(
  tx: TenantTx,
  ctx: MemberCtx,
  query: TradeJournalListQuery,
): Promise<{
  data: { items: TradeJournalEntry[]; summary: TradeJournalSummary; nextCursor: string | null };
}> {
  const after = decodeCursor(query.cursor);
  const [rows, summary] = await Promise.all([
    repository.listEntries(tx, ctx.actorMembershipId, query.limit + 1, after),
    repository.summarize(tx, ctx.actorMembershipId),
  ]);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    data: {
      items: page.map(toEntry),
      summary: {
        trades: summary.trades,
        wins: summary.wins,
        losses: summary.losses,
        netProfitLoss: Math.round((summary.net_profit_loss ?? 0) * 100) / 100,
        winRate: summary.with_result > 0 ? summary.wins / summary.with_result : null,
        planFollowedRate:
          summary.plan_answered > 0 ? summary.plan_followed / summary.plan_answered : null,
      },
      nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
    },
  };
}

export async function addTradeJournalEntry(
  tx: TenantTx,
  ctx: MemberCtx,
  body: TradeJournalEntryBody,
): Promise<{ data: TradeJournalEntry }> {
  assertTradeDay(body.tradedOn);
  const row = await repository.insertEntry(tx, ctx.tenantId, ctx.actorMembershipId, body);
  return { data: toEntry(row) };
}

export async function updateTradeJournalEntry(
  tx: TenantTx,
  ctx: MemberCtx,
  entryId: string,
  body: TradeJournalEntryBody,
): Promise<{ data: TradeJournalEntry }> {
  assertTradeDay(body.tradedOn);
  const row = await repository.updateEntry(tx, ctx.actorMembershipId, entryId, body);
  if (!row) throw notFound("trade");
  return { data: toEntry(row) };
}

export async function deleteTradeJournalEntry(
  tx: TenantTx,
  ctx: MemberCtx,
  entryId: string,
): Promise<{ data: { id: string; deleted: true } }> {
  if (!(await repository.deleteEntry(tx, ctx.actorMembershipId, entryId))) {
    throw notFound("trade");
  }
  return { data: { id: entryId, deleted: true } };
}

export async function listHabits(
  tx: TenantTx,
  ctx: MemberCtx,
): Promise<{ data: { items: Habit[]; maxHabits: number } }> {
  const rows = await repository.listHabits(tx, ctx.actorMembershipId);
  return { data: { items: rows.map(toHabit), maxHabits: MAX_HABITS } };
}

export async function addHabit(
  tx: TenantTx,
  ctx: MemberCtx,
  body: HabitBody,
): Promise<{ data: Habit }> {
  if ((await repository.countHabits(tx, ctx.actorMembershipId)) >= MAX_HABITS) {
    throw invalid(`You can track up to ${String(MAX_HABITS)} habits. Remove one to add another.`);
  }
  const row = await repository.insertHabit(tx, ctx.tenantId, ctx.actorMembershipId, body.name);
  return { data: toHabit(row) };
}

export async function renameHabit(
  tx: TenantTx,
  ctx: MemberCtx,
  habitId: string,
  body: HabitBody,
): Promise<{ data: Habit }> {
  const row = await repository.renameHabit(tx, ctx.actorMembershipId, habitId, body.name);
  if (!row) throw notFound("habit");
  return { data: toHabit(row) };
}

export async function setHabitCheckIn(
  tx: TenantTx,
  ctx: MemberCtx,
  habitId: string,
  body: HabitCheckInBody,
): Promise<{ data: Habit }> {
  // The learner's own today can be a day either side of the server's.
  const now = Date.now();
  const latest = new Date(now + 36 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const earliest = new Date(now - 366 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (body.date > latest || body.date < earliest) {
    throw invalid("You can tick today or a day in the past year.");
  }
  const row = await repository.setHabitDay(
    tx,
    ctx.actorMembershipId,
    habitId,
    body.date,
    body.checked,
  );
  if (!row) throw notFound("habit");
  return { data: toHabit(row) };
}

export async function deleteHabit(
  tx: TenantTx,
  ctx: MemberCtx,
  habitId: string,
): Promise<{ data: { id: string; deleted: true } }> {
  if (!(await repository.deleteHabit(tx, ctx.actorMembershipId, habitId))) {
    throw notFound("habit");
  }
  return { data: { id: habitId, deleted: true } };
}
