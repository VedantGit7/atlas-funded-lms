import type { TenantTx } from "@atlas/db";
import type { TradeJournalEntryBody } from "./trading-tools.schemas";

/**
 * Storage for the free trading tools (migration 137). Every statement is
 * scoped to one member: row level security keeps academies apart, and the
 * member's id in each WHERE clause keeps learners apart.
 */

export type TradeJournalRow = {
  id: string;
  traded_on: string;
  instrument: string;
  direction: "long" | "short";
  entry_price: number | null;
  exit_price: number | null;
  quantity: number | null;
  profit_loss: number | null;
  setup: string | null;
  notes: string | null;
  followed_plan: boolean | null;
  created_at: Date;
  updated_at: Date;
};

export type TradeJournalSummaryRow = {
  trades: number;
  wins: number;
  losses: number;
  with_result: number;
  net_profit_loss: number | null;
  plan_answered: number;
  plan_followed: number;
};

export type HabitRow = {
  id: string;
  name: string;
  position: number;
  checked_on: string[];
  created_at: Date;
};

const ENTRY_COLUMNS = `
  id::text, to_char(traded_on, 'YYYY-MM-DD') AS traded_on, instrument, direction,
  entry_price::float8 AS entry_price, exit_price::float8 AS exit_price,
  quantity::float8 AS quantity, profit_loss::float8 AS profit_loss,
  setup, notes, followed_plan, created_at, updated_at
`;

const HABIT_COLUMNS = `
  id::text, name, position,
  ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(checked_on) AS d ORDER BY d DESC) AS checked_on,
  created_at
`;

/** The days kept on a habit: about a year back from the newest. */
const HABIT_DAYS_KEPT = 370;

export type JournalCursor = { tradedOn: string; createdAt: string; id: string };

export const tradingToolsRepository = {
  async listEntries(
    tx: TenantTx,
    membershipId: string,
    limit: number,
    after: JournalCursor | null,
  ): Promise<TradeJournalRow[]> {
    if (after) {
      return tx.$queryRawUnsafe<TradeJournalRow[]>(
        `SELECT ${ENTRY_COLUMNS} FROM trade_journal_entries
         WHERE membership_id = $1::uuid
           AND (traded_on, created_at, id) < ($2::date, $3::timestamptz, $4::uuid)
         ORDER BY traded_on DESC, created_at DESC, id DESC
         LIMIT $5`,
        membershipId,
        after.tradedOn,
        after.createdAt,
        after.id,
        limit,
      );
    }
    return tx.$queryRawUnsafe<TradeJournalRow[]>(
      `SELECT ${ENTRY_COLUMNS} FROM trade_journal_entries
       WHERE membership_id = $1::uuid
       ORDER BY traded_on DESC, created_at DESC, id DESC
       LIMIT $2`,
      membershipId,
      limit,
    );
  },

  async summarize(tx: TenantTx, membershipId: string): Promise<TradeJournalSummaryRow> {
    const rows = await tx.$queryRaw<TradeJournalSummaryRow[]>`
      SELECT count(*)::int AS trades,
             count(*) FILTER (WHERE profit_loss > 0)::int AS wins,
             count(*) FILTER (WHERE profit_loss < 0)::int AS losses,
             count(profit_loss)::int AS with_result,
             sum(profit_loss)::float8 AS net_profit_loss,
             count(followed_plan)::int AS plan_answered,
             count(*) FILTER (WHERE followed_plan)::int AS plan_followed
      FROM trade_journal_entries
      WHERE membership_id = ${membershipId}::uuid`;
    return (
      rows[0] ?? {
        trades: 0,
        wins: 0,
        losses: 0,
        with_result: 0,
        net_profit_loss: null,
        plan_answered: 0,
        plan_followed: 0,
      }
    );
  },

  async insertEntry(
    tx: TenantTx,
    tenantId: string,
    membershipId: string,
    body: TradeJournalEntryBody,
  ): Promise<TradeJournalRow> {
    const rows = await tx.$queryRawUnsafe<TradeJournalRow[]>(
      `INSERT INTO trade_journal_entries
         (tenant_id, membership_id, traded_on, instrument, direction, entry_price, exit_price,
          quantity, profit_loss, setup, notes, followed_plan)
       VALUES ($1::uuid, $2::uuid, $3::date, $4, $5, $6::numeric, $7::numeric, $8::numeric,
               $9::numeric, $10, $11, $12)
       RETURNING ${ENTRY_COLUMNS}`,
      tenantId,
      membershipId,
      body.tradedOn,
      body.instrument,
      body.direction,
      body.entryPrice,
      body.exitPrice,
      body.quantity,
      body.profitLoss,
      body.setup,
      body.notes,
      body.followedPlan,
    );
    const row = rows[0];
    if (!row) throw new Error("trade journal insert returned no row");
    return row;
  },

  async updateEntry(
    tx: TenantTx,
    membershipId: string,
    entryId: string,
    body: TradeJournalEntryBody,
  ): Promise<TradeJournalRow | null> {
    const rows = await tx.$queryRawUnsafe<TradeJournalRow[]>(
      `UPDATE trade_journal_entries
       SET traded_on = $3::date, instrument = $4, direction = $5, entry_price = $6::numeric,
           exit_price = $7::numeric, quantity = $8::numeric, profit_loss = $9::numeric,
           setup = $10, notes = $11, followed_plan = $12, updated_at = now()
       WHERE id = $1::uuid AND membership_id = $2::uuid
       RETURNING ${ENTRY_COLUMNS}`,
      entryId,
      membershipId,
      body.tradedOn,
      body.instrument,
      body.direction,
      body.entryPrice,
      body.exitPrice,
      body.quantity,
      body.profitLoss,
      body.setup,
      body.notes,
      body.followedPlan,
    );
    return rows[0] ?? null;
  },

  async deleteEntry(tx: TenantTx, membershipId: string, entryId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      DELETE FROM trade_journal_entries
      WHERE id = ${entryId}::uuid AND membership_id = ${membershipId}::uuid
      RETURNING id::text`;
    return rows.length > 0;
  },

  async listHabits(tx: TenantTx, membershipId: string): Promise<HabitRow[]> {
    return tx.$queryRawUnsafe<HabitRow[]>(
      `SELECT ${HABIT_COLUMNS} FROM learner_habits
       WHERE membership_id = $1::uuid AND archived_at IS NULL
       ORDER BY position, created_at, id`,
      membershipId,
    );
  },

  async countHabits(tx: TenantTx, membershipId: string): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM learner_habits
      WHERE membership_id = ${membershipId}::uuid AND archived_at IS NULL`;
    return rows[0]?.n ?? 0;
  },

  async insertHabit(
    tx: TenantTx,
    tenantId: string,
    membershipId: string,
    name: string,
  ): Promise<HabitRow> {
    const rows = await tx.$queryRawUnsafe<HabitRow[]>(
      `INSERT INTO learner_habits (tenant_id, membership_id, name, position)
       VALUES ($1::uuid, $2::uuid, $3,
         (SELECT coalesce(max(position) + 1, 0) FROM learner_habits
          WHERE membership_id = $2::uuid AND archived_at IS NULL))
       RETURNING ${HABIT_COLUMNS}`,
      tenantId,
      membershipId,
      name,
    );
    const row = rows[0];
    if (!row) throw new Error("habit insert returned no row");
    return row;
  },

  async renameHabit(
    tx: TenantTx,
    membershipId: string,
    habitId: string,
    name: string,
  ): Promise<HabitRow | null> {
    const rows = await tx.$queryRawUnsafe<HabitRow[]>(
      `UPDATE learner_habits SET name = $3, updated_at = now()
       WHERE id = $1::uuid AND membership_id = $2::uuid AND archived_at IS NULL
       RETURNING ${HABIT_COLUMNS}`,
      habitId,
      membershipId,
      name,
    );
    return rows[0] ?? null;
  },

  /** Ticks or unticks one day, keeping about a year of days. */
  async setHabitDay(
    tx: TenantTx,
    membershipId: string,
    habitId: string,
    date: string,
    checked: boolean,
  ): Promise<HabitRow | null> {
    const rows = await tx.$queryRawUnsafe<HabitRow[]>(
      `UPDATE learner_habits
       SET checked_on = ARRAY(
             SELECT DISTINCT d FROM unnest(
               CASE WHEN $4::boolean THEN array_append(checked_on, $3::date)
                    ELSE array_remove(checked_on, $3::date) END
             ) AS d
             WHERE d > (SELECT coalesce(max(x), $3::date) FROM unnest(
                          CASE WHEN $4::boolean THEN array_append(checked_on, $3::date)
                               ELSE checked_on END) AS x) - $5::int
             ORDER BY d),
           updated_at = now()
       WHERE id = $1::uuid AND membership_id = $2::uuid AND archived_at IS NULL
       RETURNING ${HABIT_COLUMNS}`,
      habitId,
      membershipId,
      date,
      checked,
      HABIT_DAYS_KEPT,
    );
    return rows[0] ?? null;
  },

  async deleteHabit(tx: TenantTx, membershipId: string, habitId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      DELETE FROM learner_habits
      WHERE id = ${habitId}::uuid AND membership_id = ${membershipId}::uuid
      RETURNING id::text`;
    return rows.length > 0;
  },
};
