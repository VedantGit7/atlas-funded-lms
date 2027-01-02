import { z } from "zod";

/**
 * Trading drills on lessons (competitor plan #13): a task such as "open a buy
 * with a stop loss no more than $5 away, risking at most 1%", done in a short
 * simulated gold market and checked on the server.
 */

const money = z.number();

/**
 * The simulated market's scenarios. Written out here because the web's
 * contracts can't import the engine; a unit test keeps it equal to the
 * engine's SCENARIO_KINDS.
 */
export const DRILL_SCENARIO_KINDS = [
  "calm_range",
  "uptrend",
  "downtrend",
  "choppy",
  "crash",
  "spike",
  "gap_up",
  "gap_down",
  "slow_grind",
  "normal",
] as const;
const optionalLimit = (min: number, max: number) =>
  z.number().min(min).max(max).nullable().default(null);

export const drillChecksSchema = z
  .object({
    side: z.enum(["any", "buy", "sell"]).default("any"),
    stopLossRequired: z.boolean().default(true),
    /** Dollars between the fill price and the stop. */
    minStopDistance: optionalLimit(0.01, 1000),
    maxStopDistance: optionalLimit(0.01, 1000),
    /** Loss at the stop as a share of the balance, in percent. */
    maxRiskPercent: optionalLimit(0.1, 20),
    takeProfitRequired: z.boolean().default(false),
    /** Target distance divided by stop distance. */
    minRewardRisk: optionalLimit(0.5, 20),
    minLots: optionalLimit(0.01, 100),
    maxLots: optionalLimit(0.01, 100),
  })
  .strict()
  .refine(
    (checks) =>
      checks.minStopDistance === null ||
      checks.maxStopDistance === null ||
      checks.minStopDistance <= checks.maxStopDistance,
    {
      message: "The smallest stop distance can't be more than the largest.",
      path: ["minStopDistance"],
    },
  )
  .refine(
    (checks) =>
      checks.minLots === null || checks.maxLots === null || checks.minLots <= checks.maxLots,
    { message: "The smallest size can't be more than the largest.", path: ["minLots"] },
  );

export const drillSettingsSchema = z
  .object({
    title: z.string().trim().min(3).max(80),
    /** What the learner is asked to do, in plain words. */
    task: z.string().trim().min(10).max(1000),
    /** Pass on the first order that meets every check, or only once such a trade closes in profit. */
    goal: z.enum(["place_order", "close_in_profit"]).default("place_order"),
    /**
     * Passing completes the lesson, and "Mark complete" waits for a pass, as
     * for a quiz lesson. Off: the drill is practice and the learner marks the
     * lesson complete.
     */
    passCompletesLesson: z.boolean().default(true),
    market: z
      .object({
        scenario: z.enum(DRILL_SCENARIO_KINDS).default("normal"),
        startPrice: z.number().min(100).max(100_000).default(2350),
        /** Length of the drill's market, in market minutes. */
        minutes: z.number().int().min(5).max(240).default(30),
        /** Market seconds that pass for each real second the drill is open. */
        speed: z.number().int().min(1).max(60).default(10),
        spread: z.number().min(0).max(5).default(0.3),
      })
      .strict(),
    account: z
      .object({
        startingBalance: z.number().min(100).max(1_000_000).default(10_000),
        leverage: z.number().int().min(1).max(500).default(20),
      })
      .strict(),
    checks: drillChecksSchema,
  })
  .strict();

export const saveDrillBodySchema = z
  .object({ enabled: z.boolean(), settings: drillSettingsSchema })
  .strict();

export const drillCheckResultSchema = z.object({
  key: z.string(),
  label: z.string(),
  passed: z.boolean(),
  detail: z.string().nullable(),
});

export const studioDrillResponseSchema = z.object({
  data: z.object({
    lessonId: z.uuid(),
    enabled: z.boolean(),
    settings: drillSettingsSchema.nullable(),
    stats: z.object({
      learners: z.number().int().nonnegative(),
      passed: z.number().int().nonnegative(),
    }),
  }),
});

const candleSchema = z.object({ t: z.number(), o: money, h: money, l: money, c: money });

export const drillAttemptSchema = z.object({
  status: z.enum(["IN_PROGRESS", "PASSED", "ENDED"]),
  tries: z.number().int().positive(),
  passedAt: z.iso.datetime().nullable(),
  second: z.number().int().nonnegative(),
  totalSeconds: z.number().int().positive(),
  /** Market seconds per real second while the drill is open. */
  speed: z.number().int().positive(),
  quote: z.object({ bid: money, ask: money }).nullable(),
  candles: z.array(candleSchema),
  balance: money,
  equity: money,
  positions: z.array(
    z.object({
      id: z.string(),
      side: z.enum(["buy", "sell"]),
      lots: money,
      entryPrice: money,
      stopLoss: money.nullable(),
      takeProfit: money.nullable(),
      profit: money,
      qualifying: z.boolean(),
    }),
  ),
  closedTrades: z.array(
    z.object({
      id: z.string(),
      side: z.enum(["buy", "sell"]),
      lots: money,
      entryPrice: money,
      exitPrice: money,
      profit: money,
      reason: z.string(),
    }),
  ),
  lastChecks: z
    .object({ passed: z.boolean(), results: z.array(drillCheckResultSchema) })
    .nullable(),
});

export const learnerDrillSchema = z.object({
  lessonId: z.uuid(),
  title: z.string(),
  task: z.string(),
  goal: z.enum(["place_order", "close_in_profit"]),
  /** What is checked on each order, in plain words. */
  checklist: z.array(z.string()),
  startingBalance: money,
  /** Passing completes the lesson (the drill's "passCompletesLesson"). */
  completesLesson: z.boolean(),
  attempt: drillAttemptSchema.nullable(),
});

export const learnerDrillResponseSchema = z.object({ data: learnerDrillSchema.nullable() });

export const drillActionBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }).strict(),
  z.object({ action: z.literal("tick") }).strict(),
  z
    .object({
      action: z.literal("order"),
      side: z.enum(["buy", "sell"]),
      lots: z.number().min(0.01).max(100),
      stopLoss: z.number().positive().nullable(),
      takeProfit: z.number().positive().nullable(),
    })
    .strict(),
  z.object({ action: z.literal("close"), positionId: z.string().min(1).max(40) }).strict(),
]);

export const drillActionResponseSchema = z.object({
  data: z.object({
    drill: learnerDrillSchema,
    /** Set when the engine refused the order (for example, the stop is on the wrong side). */
    rejection: z.string().nullable(),
    /** This action passed the drill and completed the lesson. */
    lessonCompleted: z.boolean(),
  }),
});

export type DrillSettings = z.infer<typeof drillSettingsSchema>;
export type DrillChecks = z.infer<typeof drillChecksSchema>;
export type DrillCheckResult = z.infer<typeof drillCheckResultSchema>;
export type LearnerDrill = z.infer<typeof learnerDrillSchema>;
export type LearnerDrillResponse = z.infer<typeof learnerDrillResponseSchema>;
export type DrillActionResponse = z.infer<typeof drillActionResponseSchema>;
export type StudioDrillResponse = z.infer<typeof studioDrillResponseSchema>;
export type DrillActionBody = z.infer<typeof drillActionBodySchema>;
