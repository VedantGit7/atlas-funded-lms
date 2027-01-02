import { randomBytes, randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import { catchUp } from "../trading-competitions/engine/market-replay";
import { newMarketSeed, quoteFromMid } from "../trading-competitions/engine/simulated-market";
import {
  closePosition,
  equityOf,
  exitPriceFor,
  finishAccount,
  openAccount,
  placeOrder,
  positionProfit,
  type AccountState,
  type Quote,
} from "../trading-competitions/engine/trading-engine";
import {
  chartTime,
  checkDrillOrder,
  drillChecklist,
  drillContext,
  nextMarketSecond,
} from "./drill-engine";
import {
  drillActionBodySchema,
  drillActionResponseSchema,
  drillSettingsSchema,
  learnerDrillResponseSchema,
  saveDrillBodySchema,
  studioDrillResponseSchema,
  type DrillCheckResult,
  type DrillSettings,
  type LearnerDrill,
} from "./drills.schemas";
import { recordLessonProgress } from "../lessons/lesson-progress.service";

/**
 * Trading drills on lessons (competitor plan #13). Prices always come from
 * the drill's simulated market on the server, never from the browser, and
 * each order is checked here against the drill's rules.
 */

const CHART_CANDLES = 90;
const RECENT_TRADES = 10;

type DrillRow = { id: string; is_enabled: boolean; settings_json: unknown };

type AttemptRow = {
  id: string;
  seed: string;
  market_second: number;
  last_seen_at: Date;
  account_json: unknown;
  qualifying_position_ids: string[];
  last_checks_json: unknown;
  status: "IN_PROGRESS" | "PASSED" | "ENDED";
  tries: number;
  passed_at: Date | null;
};

type LastChecks = { passed: boolean; results: DrillCheckResult[] };

function invalid(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

function noDrill(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "This lesson has no drill.",
  });
}

async function findDrill(tx: TenantTx, lessonId: string): Promise<DrillRow | null> {
  const rows = await tx.$queryRaw<DrillRow[]>`
    select id::text, is_enabled, settings_json from lesson_drills
    where lesson_id = ${lessonId}::uuid limit 1
  `;
  return rows[0] ?? null;
}

function readSettings(row: DrillRow | null): DrillSettings | null {
  if (!row) return null;
  const parsed = drillSettingsSchema.safeParse(row.settings_json);
  return parsed.success ? parsed.data : null;
}

async function findAttempt(
  tx: TenantTx,
  drillId: string,
  membershipId: string,
  lock: boolean,
): Promise<AttemptRow | null> {
  const rows = await tx.$queryRawUnsafe<AttemptRow[]>(
    `select id::text, seed, market_second, last_seen_at, account_json, qualifying_position_ids,
            last_checks_json, status, tries, passed_at
     from lesson_drill_attempts
     where drill_id = $1::uuid and membership_id = $2::uuid
     limit 1 ${lock ? "for update" : ""}`,
    drillId,
    membershipId,
  );
  return rows[0] ?? null;
}

/* ------------------------------------------------------------------------ */
/* Studio                                                                   */
/* ------------------------------------------------------------------------ */

export async function getStudioDrill(tx: TenantTx, lessonId: string) {
  const row = await findDrill(tx, lessonId);
  const stats = row
    ? await tx.$queryRaw<Array<{ learners: bigint; passed: bigint }>>`
        select count(*)::bigint as learners, count(passed_at)::bigint as passed
        from lesson_drill_attempts where drill_id = ${row.id}::uuid
      `
    : [];
  return studioDrillResponseSchema.parse({
    data: {
      lessonId,
      enabled: row?.is_enabled ?? false,
      settings: readSettings(row),
      stats: {
        learners: Number(stats[0]?.learners ?? 0n),
        passed: Number(stats[0]?.passed ?? 0n),
      },
    },
  });
}

export async function saveStudioDrill(tx: TenantTx, lessonId: string, rawBody: unknown) {
  const body = saveDrillBodySchema.parse(rawBody);
  const existing = await findDrill(tx, lessonId);
  const settings = JSON.stringify(body.settings);
  if (existing) {
    await tx.$executeRaw`
      update lesson_drills set is_enabled = ${body.enabled}, settings_json = ${settings}::jsonb,
        updated_at = now()
      where id = ${existing.id}::uuid
    `;
  } else {
    await tx.$executeRaw`
      insert into lesson_drills (id, tenant_id, lesson_id, is_enabled, settings_json)
      values (${randomUUID()}::uuid, app.current_tenant_id(), ${lessonId}::uuid, ${body.enabled},
        ${settings}::jsonb)
    `;
  }
  return getStudioDrill(tx, lessonId);
}

/* ------------------------------------------------------------------------ */
/* Learner                                                                  */
/* ------------------------------------------------------------------------ */

type Synced = {
  account: AccountState;
  second: number;
  status: AttemptRow["status"];
  passedAt: Date | null;
};

function quoteAtSecond(settings: DrillSettings, seed: string, second: number): Quote | null {
  const context = drillContext(settings, seed);
  if (second >= context.market.totalSeconds) return null;
  return quoteFromMid(context.market.midAt(second), settings.market.spread);
}

/** A qualifying trade closed in profit ("close in profit" drills). */
function closedInProfit(account: AccountState, qualifying: string[]): boolean {
  return account.closedTrades.some((trade) => qualifying.includes(trade.id) && trade.profit > 0);
}

/** Runs the attempt's market up to now, ending it when its market runs out. */
function syncAttempt(settings: DrillSettings, attempt: AttemptRow, now: Date): Synced {
  const context = drillContext(settings, attempt.seed);
  const total = context.market.totalSeconds;
  const second = nextMarketSecond({
    marketSecond: attempt.market_second,
    lastSeenAt: attempt.last_seen_at,
    now,
    speed: settings.market.speed,
    totalSeconds: total,
  });
  let account = catchUp(
    attempt.account_json as AccountState,
    context,
    attempt.market_second,
    second,
  );
  let status = attempt.status;
  let passedAt = attempt.passed_at;
  if (
    settings.goal === "close_in_profit" &&
    status === "IN_PROGRESS" &&
    closedInProfit(account, attempt.qualifying_position_ids)
  ) {
    status = "PASSED";
    passedAt = passedAt ?? now;
  }
  if (second >= total && account.positions.length > 0) {
    const quote = quoteFromMid(context.market.midAt(total), settings.market.spread);
    account = finishAccount(account, quote, { second: total, day: 0 });
    if (
      settings.goal === "close_in_profit" &&
      status === "IN_PROGRESS" &&
      closedInProfit(account, attempt.qualifying_position_ids)
    ) {
      status = "PASSED";
      passedAt = passedAt ?? now;
    }
  }
  if (second >= total && status === "IN_PROGRESS") status = "ENDED";
  return { account, second, status, passedAt };
}

function toLearnerDrill(
  lessonId: string,
  settings: DrillSettings,
  attempt: (AttemptRow & { synced: Synced }) | null,
): LearnerDrill {
  const base = {
    lessonId,
    title: settings.title,
    task: settings.task,
    goal: settings.goal,
    checklist: drillChecklist(settings.checks),
    startingBalance: settings.account.startingBalance,
    completesLesson: settings.passCompletesLesson,
  };
  if (!attempt) return { ...base, attempt: null };
  const { account, second, status, passedAt } = attempt.synced;
  const context = drillContext(settings, attempt.seed);
  const quote = quoteAtSecond(settings, attempt.seed, second);
  const markQuote = quote ?? quoteFromMid(context.market.midAt(second), settings.market.spread);
  const lastChecks = (attempt.last_checks_json ?? null) as LastChecks | null;
  return {
    ...base,
    attempt: {
      status,
      tries: attempt.tries,
      passedAt: passedAt?.toISOString() ?? null,
      second,
      totalSeconds: context.market.totalSeconds,
      speed: settings.market.speed,
      quote,
      candles: context.market.candlesUpTo(second, CHART_CANDLES).map((candle) => ({
        t: chartTime(candle.minute),
        o: candle.open,
        h: candle.high,
        l: candle.low,
        c: candle.close,
      })),
      balance: account.balance,
      equity: equityOf(account, markQuote),
      positions: account.positions.map((position) => ({
        id: position.id,
        side: position.side,
        lots: position.lots,
        entryPrice: position.entryPrice,
        stopLoss: position.stopLoss,
        takeProfit: position.takeProfit,
        profit: positionProfit(position, exitPriceFor(position.side, markQuote)),
        qualifying: attempt.qualifying_position_ids.includes(position.id),
      })),
      closedTrades: account.closedTrades
        .slice(-RECENT_TRADES)
        .reverse()
        .map((trade) => ({
          id: trade.id,
          side: trade.side,
          lots: trade.lots,
          entryPrice: trade.entryPrice,
          exitPrice: trade.exitPrice,
          profit: trade.profit,
          reason: trade.reason,
        })),
      lastChecks,
    },
  };
}

async function loadLearnerDrill(tx: TenantTx, lessonId: string) {
  const row = await findDrill(tx, lessonId);
  const settings = readSettings(row);
  if (!row || !row.is_enabled || !settings) return null;
  return { row, settings };
}

/** The lesson's drill and the learner's attempt as last saved (the page's first paint). */
export async function getLearnerDrill(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  const loaded = await loadLearnerDrill(tx, lessonId);
  if (!loaded) return learnerDrillResponseSchema.parse({ data: null });
  const attempt = await findAttempt(tx, loaded.row.id, ctx.actorMembershipId, false);
  // Reading does not move the market: the last saved moment, as if no time passed.
  const synced = attempt ? syncAttempt(loaded.settings, attempt, attempt.last_seen_at) : null;
  return learnerDrillResponseSchema.parse({
    data: toLearnerDrill(
      lessonId,
      loaded.settings,
      attempt && synced ? { ...attempt, synced } : null,
    ),
  });
}

async function saveAttempt(
  tx: TenantTx,
  attemptId: string,
  synced: Synced,
  now: Date,
  extra: { qualifying?: string[]; lastChecks?: LastChecks | null } = {},
) {
  await tx.$executeRaw`
    update lesson_drill_attempts
    set market_second = ${synced.second}, last_seen_at = ${now}, account_json = ${JSON.stringify(synced.account)}::jsonb,
        status = ${synced.status}, passed_at = ${synced.passedAt},
        qualifying_position_ids = coalesce(${extra.qualifying ?? null}::text[], qualifying_position_ids),
        last_checks_json = case when ${extra.lastChecks !== undefined} then ${
          extra.lastChecks === undefined || extra.lastChecks === null
            ? null
            : JSON.stringify(extra.lastChecks)
        }::jsonb else last_checks_json end,
        updated_at = now()
    where id = ${attemptId}::uuid
  `;
}

async function startAttempt(
  tx: TenantTx,
  ctx: ServiceCtx,
  drillId: string,
  settings: DrillSettings,
  now: Date,
) {
  const seed = newMarketSeed((size) => randomBytes(size));
  const context = drillContext(settings, seed);
  const account = openAccount(context.rules, { second: 0, day: 0 });
  await tx.$executeRaw`
    insert into lesson_drill_attempts (
      id, tenant_id, drill_id, membership_id, seed, market_second, last_seen_at, account_json
    ) values (
      ${randomUUID()}::uuid, app.current_tenant_id(), ${drillId}::uuid, ${ctx.actorMembershipId}::uuid,
      ${seed}, 0, ${now}, ${JSON.stringify(account)}::jsonb
    )
    on conflict (tenant_id, drill_id, membership_id) do update set
      seed = excluded.seed, market_second = 0, last_seen_at = excluded.last_seen_at,
      account_json = excluded.account_json, qualifying_position_ids = '{}',
      last_checks_json = null, status = 'IN_PROGRESS',
      tries = lesson_drill_attempts.tries + 1, updated_at = now()
  `;
}

/** Start (or start again), keep the market moving, place an order, or close a trade. */
export async function runDrillAction(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  rawBody: unknown,
) {
  const body = drillActionBodySchema.parse(rawBody);
  const loaded = await loadLearnerDrill(tx, lessonId);
  if (!loaded) throw noDrill();
  const { row, settings } = loaded;
  const now = new Date();
  let rejection: string | null = null;

  if (body.action === "start") {
    await startAttempt(tx, ctx, row.id, settings, now);
  }

  const attempt = await findAttempt(tx, row.id, ctx.actorMembershipId, true);
  if (!attempt) {
    if (body.action === "tick") {
      return drillActionResponseSchema.parse({
        data: { drill: toLearnerDrill(lessonId, settings, null), rejection: null },
      });
    }
    throw invalid("Start the drill first.");
  }

  let synced = syncAttempt(settings, attempt, now);
  let qualifying = attempt.qualifying_position_ids;
  let lastChecks: LastChecks | null | undefined;

  if (body.action === "order" || body.action === "close") {
    const quote = quoteAtSecond(settings, attempt.seed, synced.second);
    if (!quote || synced.status === "ENDED") {
      rejection = "This try's market has ended. Start again for a new market.";
    } else if (body.action === "order") {
      const context = drillContext(settings, attempt.seed);
      const balanceBefore = synced.account.balance;
      const result = placeOrder(
        synced.account,
        context.rules,
        {
          side: body.side,
          lots: body.lots,
          stopLoss: body.stopLoss,
          takeProfit: body.takeProfit,
          note: null,
        },
        quote,
        { second: synced.second, day: 0 },
      );
      synced = { ...synced, account: result.state };
      if (!result.ok) {
        rejection = result.message;
      } else {
        const opened = result.state.positions.at(-1);
        if (opened) {
          const checked = checkDrillOrder(
            settings.checks,
            {
              side: opened.side,
              lots: opened.lots,
              entryPrice: opened.entryPrice,
              stopLoss: opened.stopLoss,
              takeProfit: opened.takeProfit,
            },
            balanceBefore,
          );
          lastChecks = checked;
          if (checked.passed) {
            qualifying = [...qualifying, opened.id];
            if (settings.goal === "place_order" && synced.status === "IN_PROGRESS") {
              synced = { ...synced, status: "PASSED", passedAt: synced.passedAt ?? now };
            }
          }
        }
      }
    } else {
      const result = closePosition(synced.account, body.positionId, quote, {
        second: synced.second,
        day: 0,
      });
      synced = { ...synced, account: result.state };
      if (!result.ok) rejection = result.message;
      if (
        settings.goal === "close_in_profit" &&
        synced.status === "IN_PROGRESS" &&
        closedInProfit(synced.account, qualifying)
      ) {
        synced = { ...synced, status: "PASSED", passedAt: synced.passedAt ?? now };
      }
    }
  }

  await saveAttempt(tx, attempt.id, synced, now, {
    qualifying,
    ...(lastChecks !== undefined ? { lastChecks } : {}),
  });
  const lessonCompleted =
    settings.passCompletesLesson && attempt.passed_at === null && synced.passedAt !== null
      ? await completeLessonForPass(tx, ctx, lessonId)
      : false;
  const saved = await findAttempt(tx, row.id, ctx.actorMembershipId, false);
  if (!saved) throw noDrill();
  return drillActionResponseSchema.parse({
    data: {
      drill: toLearnerDrill(lessonId, settings, {
        ...saved,
        synced: {
          account: synced.account,
          second: synced.second,
          status: synced.status,
          passedAt: synced.passedAt,
        },
      }),
      rejection,
      lessonCompleted,
    },
  });
}

/**
 * The first pass completes the lesson, recorded as the learner so the course
 * completes and `lesson.completed` is published as for any lesson. Someone
 * who can't progress in the course (staff trying the drill, an ended
 * enrolment) keeps the pass without a completion.
 */
async function completeLessonForPass(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
): Promise<boolean> {
  try {
    const result = await recordLessonProgress(tx, ctx, lessonId, { completed: true });
    return result.data.status === "completed";
  } catch (error) {
    if (error instanceof AtlasHttpError) return false;
    throw error;
  }
}
