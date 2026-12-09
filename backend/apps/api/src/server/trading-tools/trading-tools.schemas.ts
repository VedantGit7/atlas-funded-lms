import { z } from "zod";

/**
 * The free trading tools a learner keeps in their account (QA review 1
 * decision D4): the trade journal and the habit tracker. The risk calculator
 * runs in the browser and keeps nothing.
 */

const priceSchema = z
  .number({ error: "Enter a number." })
  .positive({ error: "Enter a number above zero." })
  .max(100_000_000_000, { error: "That number is too large." })
  .nullable();

export const tradeDirectionSchema = z.enum(["long", "short"]);

/** A trade as the learner writes it; a whole entry is sent on every save. */
export const tradeJournalEntryBodySchema = z
  .object({
    tradedOn: z.iso.date({ error: "Choose the day of the trade." }),
    instrument: z
      .string()
      .trim()
      .min(1, { error: "Enter the market you traded, like EURUSD or NIFTY." })
      .max(40, { error: "Keep the market name under 40 characters." }),
    direction: tradeDirectionSchema,
    entryPrice: priceSchema.default(null),
    exitPrice: priceSchema.default(null),
    quantity: priceSchema.default(null),
    profitLoss: z
      .number({ error: "Enter a number." })
      .min(-100_000_000_000)
      .max(100_000_000_000)
      .nullable()
      .default(null),
    setup: z
      .string()
      .trim()
      .max(120, { error: "Keep the setup under 120 characters." })
      .transform((value) => (value === "" ? null : value))
      .nullable()
      .default(null),
    notes: z
      .string()
      .trim()
      .max(4000, { error: "Keep notes under 4,000 characters." })
      .transform((value) => (value === "" ? null : value))
      .nullable()
      .default(null),
    followedPlan: z.boolean().nullable().default(null),
  })
  .strict();

export const tradeJournalEntrySchema = z.object({
  id: z.uuid(),
  tradedOn: z.iso.date(),
  instrument: z.string(),
  direction: tradeDirectionSchema,
  entryPrice: z.number().nullable(),
  exitPrice: z.number().nullable(),
  quantity: z.number().nullable(),
  profitLoss: z.number().nullable(),
  setup: z.string().nullable(),
  notes: z.string().nullable(),
  followedPlan: z.boolean().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** Every trade in the journal, not only the page shown. */
export const tradeJournalSummarySchema = z.object({
  trades: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  losses: z.number().int().nonnegative(),
  netProfitLoss: z.number(),
  /** Of the trades with a profit or loss written down; null with none. */
  winRate: z.number().min(0).max(1).nullable(),
  /** Of the trades where the learner said whether they followed their plan. */
  planFollowedRate: z.number().min(0).max(1).nullable(),
});

export const tradeJournalListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().max(200).optional(),
  })
  .strict();

export const tradeJournalListResponseSchema = z.object({
  data: z.object({
    items: z.array(tradeJournalEntrySchema),
    summary: tradeJournalSummarySchema,
    nextCursor: z.string().nullable(),
  }),
});

export const tradeJournalEntryResponseSchema = z.object({ data: tradeJournalEntrySchema });

export const deletedResponseSchema = z.object({
  data: z.object({ id: z.uuid(), deleted: z.literal(true) }),
});

/** Most habits a learner tracks at once. */
export const MAX_HABITS = 12;

export const habitBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, { error: "Name the habit, like “Set a stop loss on every trade”." })
      .max(60, { error: "Keep the habit under 60 characters." }),
  })
  .strict();

export const habitCheckInBodySchema = z
  .object({
    /** The learner's own day, in their time zone. */
    date: z.iso.date({ error: "Choose a day." }),
    checked: z.boolean(),
  })
  .strict();

export const habitSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  position: z.number().int(),
  /** The days ticked, newest first; about a year is kept. */
  checkedOn: z.array(z.iso.date()),
  createdAt: z.iso.datetime(),
});

export const habitListResponseSchema = z.object({
  data: z.object({ items: z.array(habitSchema), maxHabits: z.number().int() }),
});

export const habitResponseSchema = z.object({ data: habitSchema });

export type TradeJournalEntryBody = z.output<typeof tradeJournalEntryBodySchema>;
export type TradeJournalEntry = z.infer<typeof tradeJournalEntrySchema>;
export type TradeJournalSummary = z.infer<typeof tradeJournalSummarySchema>;
export type TradeJournalListQuery = z.output<typeof tradeJournalListQuerySchema>;
export type HabitBody = z.output<typeof habitBodySchema>;
export type HabitCheckInBody = z.output<typeof habitCheckInBodySchema>;
export type Habit = z.infer<typeof habitSchema>;
