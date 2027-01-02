import { z } from "zod";

/**
 * Trading competitions (client request, 1 Jan 2027): educational competitions
 * on a simulated gold market with virtual money. Winners are recognised with
 * certificates, badges and a podium place; nobody ever wins money.
 *
 * Every setting is the admin's choice. The values in the templates below are
 * suggestions only.
 */

/* ------------------------------------------------------------------------ */
/* Settings                                                                 */
/* ------------------------------------------------------------------------ */

export const SCENARIO_KIND_VALUES = [
  "normal",
  "calm_range",
  "uptrend",
  "downtrend",
  "choppy",
  "crash",
  "spike",
  "gap_up",
  "gap_down",
  "slow_grind",
] as const;
export const scenarioKindSchema = z.enum(SCENARIO_KIND_VALUES);

export const RANKING_METHOD_VALUES = [
  "risk_adjusted",
  "return_over_drawdown",
  "return_percent",
  "profit",
  "final_equity",
  "closed_profit",
  "sharpe",
  "sortino",
  "judged",
] as const;
export const rankingMethodSchema = z.enum(RANKING_METHOD_VALUES);

export const TIE_BREAK_VALUES = ["smaller_drawdown", "reached_first", "shared_place"] as const;
export const tieBreakSchema = z.enum(TIE_BREAK_VALUES);

export const LOSS_ACTION_VALUES = ["pause_day", "remove_from_ranking", "disqualify"] as const;
export const lossActionSchema = z.enum(LOSS_ACTION_VALUES);

export const ENTRY_TYPE_VALUES = ["free", "included", "paid"] as const;
export const entryTypeSchema = z.enum(ENTRY_TYPE_VALUES);

export const COMPETITION_STATUS_VALUES = [
  "draft",
  "scheduled",
  "live",
  "review",
  "final",
  "cancelled",
] as const;
export const competitionStatusSchema = z.enum(COMPETITION_STATUS_VALUES);

export const PARTICIPANT_STATUS_VALUES = [
  "registered",
  "active",
  "paused_for_day",
  "removed_from_ranking",
  "disqualified",
  "withdrawn",
] as const;
export const participantStatusSchema = z.enum(PARTICIPANT_STATUS_VALUES);

export const LEADERBOARD_COLUMN_VALUES = [
  "rank",
  "nickname",
  "score",
  "return_percent",
  "drawdown",
  "trades",
  "win_rate",
  "rule_status",
  "avg_win",
  "avg_loss",
  "avg_hold",
  "win_streak",
  "loss_streak",
  "best_trade",
] as const;

export const AWARD_KEY_VALUES = [
  "podium",
  "merit",
  "best_risk_manager",
  "most_consistent",
  "best_journal",
  "most_improved",
  "rule_perfect",
  "participation",
  /** Every member of a team placed on the team podium (migration 140). */
  "team_podium",
] as const;
export const awardKeySchema = z.enum(AWARD_KEY_VALUES);

const percent = (max: number) => z.number().min(0.1).max(max);

export const scenarioSchema = z
  .object({
    kind: scenarioKindSchema,
    minutes: z.number().int().min(1).max(89_280),
    strength: z.number().min(0.25).max(4).default(1),
  })
  .strict();

export const marketHoursSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("always") }).strict(),
  z
    .object({
      mode: z.literal("sessions"),
      startMinuteUtc: z.number().int().min(0).max(1439),
      lengthMinutes: z.number().int().min(15).max(1440),
      weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    })
    .strict(),
]);

export const marketSettingsSchema = z
  .object({
    startPrice: z.number().min(1).max(1_000_000),
    dailyVolatilityPercent: z.number().min(0.05).max(10),
    /** Dollars between the buy and sell price. */
    spread: z.number().min(0).max(100),
    scenarios: z.array(scenarioSchema).min(1).max(200),
  })
  .strict();

export const tradingRulesSchema = z
  .object({
    startingBalance: z.number().min(100).max(100_000_000),
    leverage: z.number().int().min(1).max(1000),
    commissionPerLot: z.number().min(0).max(1000).default(0),
    maxLotsPerTrade: z.number().min(0.01).max(1000).nullable(),
    maxTotalLots: z.number().min(0.01).max(10_000).nullable(),
    maxOpenPositions: z.number().int().min(1).max(1000).nullable(),
    maxTradesPerDay: z.number().int().min(1).max(10_000).nullable(),
    maxOrdersPerMinute: z.number().int().min(1).max(600).nullable(),
    minHoldSeconds: z.number().int().min(1).max(86_400).nullable(),
    stopLossRequired: z.boolean(),
    takeProfitRequired: z.boolean(),
    maxRiskPerTradePercent: percent(100).nullable(),
    allowHedging: z.boolean(),
    holdThroughBreaks: z.boolean(),
    noteRequired: z.boolean(),
    dailyLossPercent: percent(100).nullable(),
    dailyLossAction: lossActionSchema,
    overallLossPercent: percent(100).nullable(),
    overallLossMode: z.enum(["static", "trailing"]),
    overallLossAction: lossActionSchema,
    stopOutLevelPercent: z.number().min(0).max(100).default(50),
  })
  .strict();

export const qualificationSchema = z
  .object({
    minTradingDays: z.number().int().min(1).max(62).nullable(),
    minClosedTrades: z.number().int().min(1).max(10_000).nullable(),
    finishAboveStart: z.boolean(),
    consistencyCapPercent: z.number().min(1).max(100).nullable(),
    countedTradesLimit: z.number().int().min(1).max(100_000).nullable(),
    minimumDrawdownPercent: z.number().min(0.1).max(50).default(1),
  })
  .strict();

export const leaderboardSettingsSchema = z
  .object({
    columns: z
      .array(z.enum(LEADERBOARD_COLUMN_VALUES))
      .min(1)
      .max(LEADERBOARD_COLUMN_VALUES.length),
    names: z.enum(["nickname", "real_name", "masked"]),
    /** How often ranks refresh while the competition runs. */
    refreshSeconds: z.number().int().min(30).max(3600),
    visibleDuringCompetition: z.boolean(),
    placesShown: z.number().int().min(3).max(10_000).nullable(),
    showRemoved: z.boolean(),
  })
  .strict();

export const NO_AWARD_BADGES = {
  podium: null,
  merit: null,
  best_risk_manager: null,
  most_consistent: null,
  best_journal: null,
  most_improved: null,
  rule_perfect: null,
  participation: null,
  team_podium: null,
} as const;

export const awardBadgesSchema = z
  .object({
    podium: z.uuid().nullable(),
    merit: z.uuid().nullable(),
    best_risk_manager: z.uuid().nullable(),
    most_consistent: z.uuid().nullable(),
    best_journal: z.uuid().nullable(),
    most_improved: z.uuid().nullable(),
    rule_perfect: z.uuid().nullable(),
    participation: z.uuid().nullable(),
    team_podium: z.uuid().nullable().default(null),
  })
  .strict();

export const awardsSettingsSchema = z
  .object({
    podiumPlaces: z.number().int().min(1).max(10),
    meritThroughPlace: z.number().int().min(2).max(1000).nullable(),
    bestRiskManager: z.boolean(),
    mostConsistent: z.boolean(),
    bestJournal: z.boolean(),
    mostImproved: z.boolean(),
    rulePerfect: z.boolean(),
    participation: z.boolean(),
    /** Certificate for podium, merit and the special awards; none when null. */
    winnerCertificateTemplateId: z.uuid().nullable().default(null),
    /** Certificate for the participation award; none when null. */
    participationCertificateTemplateId: z.uuid().nullable().default(null),
    /** The badge each award gives; a learner who already holds a badge keeps the one they have. */
    badgeIds: awardBadgesSchema.default(NO_AWARD_BADGES),
  })
  .strict();

export const learningSettingsSchema = z
  .object({
    rulesQuiz: z.boolean(),
    kickoffUrl: z.url().max(2000).nullable().default(null),
    debriefUrl: z.url().max(2000).nullable().default(null),
    mentorReviews: z.boolean(),
    personalReport: z.boolean(),
    reflectionRequired: z.boolean(),
    copyToTradeJournal: z.boolean(),
  })
  .strict();

/** How teams are compared: never total profit, so team size does not decide it. */
export const TEAM_RANKING_VALUES = ["average_score", "average_discipline"] as const;
export const teamRankingSchema = z.enum(TEAM_RANKING_VALUES);

export const teamKeySchema = z.string().regex(/^[a-z0-9_]{1,40}$/, { error: "Unknown team." });

/** Teams or batches competing as a group (migration 140). */
export const teamSettingsSchema = z
  .object({
    enabled: z.boolean(),
    list: z
      .array(
        z
          .object({
            key: teamKeySchema,
            name: z.string().trim().min(1, { error: "Name every team." }).max(60),
          })
          .strict(),
      )
      .max(50),
    /** Learners pick their team when they join; otherwise the academy places them. */
    learnersChoose: z.boolean(),
    /** Ranked members a team needs before it gets a place. */
    minMembers: z.number().int().min(1).max(1000),
    ranking: teamRankingSchema,
    podiumPlaces: z.number().int().min(1).max(10),
  })
  .strict();

export const NO_TEAMS: z.output<typeof teamSettingsSchema> = {
  enabled: false,
  list: [],
  learnersChoose: true,
  minMembers: 3,
  ranking: "average_score",
  podiumPlaces: 3,
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .default(null);

/** Everything the admin sets for a competition; the whole set is sent on every save. */
export const competitionSettingsSchema = z
  .object({
    title: z.string().trim().min(1, { error: "Give the competition a title." }).max(120),
    summary: optionalText(500),
    description: optionalText(20_000),
    coverImageUrl: z.url().max(2000).nullable().default(null),
    entryType: entryTypeSchema,
    priceCents: z.number().int().min(1).max(100_000_000).nullable().default(null),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/, { error: "Use a three-letter currency code, like USD." })
      .nullable()
      .default(null),
    includedCourseIds: z.array(z.uuid()).max(200).default([]),
    includedPlanIds: z.array(z.uuid()).max(200).default([]),
    minAge: z.number().int().min(13).max(99).default(18),
    maxParticipants: z.number().int().min(1).max(100_000).nullable().default(null),
    registrationOpensAt: z.iso.datetime({ offset: true }).nullable().default(null),
    registrationClosesAt: z.iso.datetime({ offset: true }).nullable().default(null),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    lateJoining: z.boolean().default(true),
    marketHours: marketHoursSchema,
    market: marketSettingsSchema,
    rules: tradingRulesSchema,
    qualification: qualificationSchema,
    rankingMethod: rankingMethodSchema,
    tieBreak: tieBreakSchema,
    leaderboard: leaderboardSettingsSchema,
    awards: awardsSettingsSchema,
    learning: learningSettingsSchema,
    teams: teamSettingsSchema.default(NO_TEAMS),
    reviewHours: z.number().int().min(0).max(336).default(48),
    refundPolicy: optionalText(4000),
  })
  .strict()
  .superRefine((value, issue) => {
    const add = (path: string, message: string) => {
      issue.addIssue({ code: "custom", path: [path], message });
    };
    if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
      add("endsAt", "The competition must end after it starts.");
    }
    if (Date.parse(value.endsAt) - Date.parse(value.startsAt) > 62 * 86_400_000) {
      add("endsAt", "A competition can run for at most 62 days.");
    }
    if (
      value.registrationOpensAt &&
      value.registrationClosesAt &&
      Date.parse(value.registrationClosesAt) <= Date.parse(value.registrationOpensAt)
    ) {
      add("registrationClosesAt", "Registration must close after it opens.");
    }
    if (value.entryType === "paid" && (value.priceCents === null || value.currency === null)) {
      add("priceCents", "Set a price and currency for a paid competition.");
    }
    if (value.entryType !== "paid" && value.priceCents !== null) {
      add("priceCents", "Only paid competitions have a price.");
    }
    if (
      value.entryType === "included" &&
      value.includedCourseIds.length + value.includedPlanIds.length === 0
    ) {
      add(
        "includedCourseIds",
        "Choose at least one course or plan that includes this competition.",
      );
    }
    if (value.rankingMethod === "judged" && !value.learning.mentorReviews) {
      add("rankingMethod", "Turn on mentor reviews to rank by mentor scores.");
    }
    if (
      value.awards.meritThroughPlace !== null &&
      value.awards.meritThroughPlace <= value.awards.podiumPlaces
    ) {
      add("awards", "Merit places must come after the podium places.");
    }
    if (value.teams.enabled) {
      const list = value.teams.list;
      if (list.length < 2) add("teams", "Add at least two teams.");
      const keys = new Set(list.map((team) => team.key));
      const names = new Set(list.map((team) => team.name.toLowerCase()));
      if (keys.size !== list.length || names.size !== list.length) {
        add("teams", "Give every team its own name.");
      }
    }
  });

export type CompetitionSettings = z.output<typeof competitionSettingsSchema>;
export type CompetitionSettingsInput = z.input<typeof competitionSettingsSchema>;

/* ------------------------------------------------------------------------ */
/* Templates (suggested values only)                                        */
/* ------------------------------------------------------------------------ */

export const COMPETITION_TEMPLATE_KEYS = ["beginner", "prop_firm", "classroom"] as const;
export type CompetitionTemplateKey = (typeof COMPETITION_TEMPLATE_KEYS)[number];

type TemplateSettings = Omit<
  CompetitionSettingsInput,
  "title" | "startsAt" | "endsAt" | "entryType" | "market"
> & { days: number; market: Omit<CompetitionSettingsInput["market"], "scenarios"> };

const commonLeaderboard = {
  columns: ["rank", "nickname", "score", "return_percent", "drawdown", "trades", "rule_status"],
  names: "nickname",
  refreshSeconds: 300,
  visibleDuringCompetition: true,
  placesShown: 100,
  showRemoved: true,
} satisfies z.input<typeof leaderboardSettingsSchema>;

const commonAwards = {
  podiumPlaces: 3,
  meritThroughPlace: 10,
  bestRiskManager: true,
  mostConsistent: true,
  bestJournal: false,
  mostImproved: false,
  rulePerfect: true,
  participation: true,
} satisfies z.input<typeof awardsSettingsSchema>;

const goldMarket = { startPrice: 4000, dailyVolatilityPercent: 1, spread: 0.3 };

export const COMPETITION_TEMPLATES: Record<
  CompetitionTemplateKey,
  { label: string; settings: TemplateSettings }
> = {
  beginner: {
    label: "Beginner friendly",
    settings: {
      days: 7,
      market: goldMarket,
      marketHours: { mode: "always" },
      rules: {
        startingBalance: 10_000,
        leverage: 10,
        maxLotsPerTrade: 0.5,
        maxTotalLots: 1,
        maxOpenPositions: 3,
        maxTradesPerDay: 20,
        maxOrdersPerMinute: 10,
        minHoldSeconds: null,
        stopLossRequired: true,
        takeProfitRequired: false,
        maxRiskPerTradePercent: 2,
        allowHedging: false,
        holdThroughBreaks: true,
        noteRequired: false,
        dailyLossPercent: 5,
        dailyLossAction: "pause_day",
        overallLossPercent: 10,
        overallLossMode: "static",
        overallLossAction: "remove_from_ranking",
      },
      qualification: {
        minTradingDays: 3,
        minClosedTrades: 5,
        finishAboveStart: false,
        consistencyCapPercent: 40,
        countedTradesLimit: null,
      },
      rankingMethod: "risk_adjusted",
      tieBreak: "smaller_drawdown",
      leaderboard: commonLeaderboard,
      awards: commonAwards,
      learning: {
        rulesQuiz: true,
        mentorReviews: false,
        personalReport: true,
        reflectionRequired: true,
        copyToTradeJournal: true,
      },
    },
  },
  prop_firm: {
    label: "Prop-firm style",
    settings: {
      days: 14,
      market: goldMarket,
      marketHours: { mode: "always" },
      rules: {
        startingBalance: 100_000,
        leverage: 30,
        maxLotsPerTrade: 3,
        maxTotalLots: 10,
        maxOpenPositions: 5,
        maxTradesPerDay: 50,
        maxOrdersPerMinute: 20,
        minHoldSeconds: null,
        stopLossRequired: false,
        takeProfitRequired: false,
        maxRiskPerTradePercent: null,
        allowHedging: false,
        holdThroughBreaks: true,
        noteRequired: false,
        dailyLossPercent: 5,
        dailyLossAction: "disqualify",
        overallLossPercent: 10,
        overallLossMode: "static",
        overallLossAction: "disqualify",
      },
      qualification: {
        minTradingDays: 5,
        minClosedTrades: 10,
        finishAboveStart: false,
        consistencyCapPercent: 40,
        countedTradesLimit: null,
      },
      rankingMethod: "return_percent",
      tieBreak: "smaller_drawdown",
      leaderboard: commonLeaderboard,
      awards: { ...commonAwards, rulePerfect: false },
      learning: {
        rulesQuiz: false,
        mentorReviews: false,
        personalReport: true,
        reflectionRequired: false,
        copyToTradeJournal: true,
      },
    },
  },
  classroom: {
    label: "Classroom",
    settings: {
      days: 21,
      market: goldMarket,
      marketHours: { mode: "always" },
      rules: {
        startingBalance: 10_000,
        leverage: 20,
        maxLotsPerTrade: 0.5,
        maxTotalLots: 1.5,
        maxOpenPositions: 3,
        maxTradesPerDay: 20,
        maxOrdersPerMinute: 10,
        minHoldSeconds: null,
        stopLossRequired: true,
        takeProfitRequired: false,
        maxRiskPerTradePercent: 2,
        allowHedging: false,
        holdThroughBreaks: true,
        noteRequired: true,
        dailyLossPercent: 5,
        dailyLossAction: "pause_day",
        overallLossPercent: 10,
        overallLossMode: "static",
        overallLossAction: "remove_from_ranking",
      },
      qualification: {
        minTradingDays: 5,
        minClosedTrades: 10,
        finishAboveStart: false,
        consistencyCapPercent: 40,
        countedTradesLimit: null,
      },
      rankingMethod: "risk_adjusted",
      tieBreak: "smaller_drawdown",
      leaderboard: {
        ...commonLeaderboard,
        // Classroom results are for learning, so they show how people traded.
        columns: [
          "rank",
          "nickname",
          "score",
          "return_percent",
          "drawdown",
          "trades",
          "avg_win",
          "avg_loss",
          "avg_hold",
          "loss_streak",
          "rule_status",
        ],
      },
      awards: { ...commonAwards, bestJournal: true },
      learning: {
        rulesQuiz: true,
        mentorReviews: true,
        personalReport: true,
        reflectionRequired: true,
        copyToTradeJournal: true,
      },
    },
  },
};

/** A scenario plan that fills the competition: calm and normal trading with a few sudden moves. */
export function suggestedScenarios(totalMinutes: number): z.input<typeof scenarioSchema>[] {
  const day = 1440;
  const plan: z.input<typeof scenarioSchema>[] = [];
  const cycle: Array<[z.infer<typeof scenarioKindSchema>, number]> = [
    ["calm_range", 0.5],
    ["uptrend", 0.75],
    ["choppy", 0.5],
    ["crash", 0.25],
    ["normal", 1],
    ["downtrend", 0.5],
    ["spike", 0.25],
    ["slow_grind", 0.5],
  ];
  let used = 0;
  let index = 0;
  while (used < totalMinutes) {
    const [kind, share] = cycle[index % cycle.length] ?? ["normal", 1];
    const minutes = Math.min(totalMinutes - used, Math.max(1, Math.round(share * day)));
    plan.push({ kind, minutes });
    used += minutes;
    index += 1;
  }
  return plan;
}

export const participantParamSchema = z.object({ id: z.uuid(), participantId: z.uuid() });
export const positionParamSchema = z.object({
  id: z.uuid(),
  positionId: z.string().regex(/^p\d{1,9}$/, { error: "Unknown position." }),
});

/* ------------------------------------------------------------------------ */
/* Admin requests and responses                                             */
/* ------------------------------------------------------------------------ */

export const createCompetitionBodySchema = z
  .object({ settings: competitionSettingsSchema })
  .strict();
export const updateCompetitionBodySchema = createCompetitionBodySchema;

export const competitionStatusActionBodySchema = z
  .object({
    action: z.enum(["publish", "unpublish", "cancel", "finalise", "recompute", "issue_awards"]),
  })
  .strict();

export const competitionCountsSchema = z.object({
  participants: z.number().int(),
  active: z.number().int(),
  flagged: z.number().int(),
});

export const adminCompetitionSchema = z.object({
  id: z.uuid(),
  status: competitionStatusSchema,
  settings: competitionSettingsSchema,
  counts: competitionCountsSchema,
  resultsComputedAt: z.iso.datetime().nullable(),
  resultsFinalisedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const adminCompetitionResponseSchema = z.object({ data: adminCompetitionSchema });

export const awardIssueSummarySchema = z.object({
  certificates: z.number().int(),
  badges: z.number().int(),
  /** Awards whose certificate or badge could not be issued, and why. */
  problems: z.array(
    z.object({
      participantId: z.uuid(),
      nickname: z.string(),
      award: awardKeySchema,
      problem: z.string(),
    }),
  ),
});

export const competitionStatusResponseSchema = z.object({
  data: adminCompetitionSchema,
  /** What was issued, after confirming the results or issuing awards again. */
  issued: awardIssueSummarySchema.nullable(),
});

export const adminCompetitionListItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: competitionStatusSchema,
  entryType: entryTypeSchema,
  priceCents: z.number().int().nullable(),
  currency: z.string().nullable(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  counts: competitionCountsSchema,
});

export const adminCompetitionListResponseSchema = z.object({
  data: z.object({ items: z.array(adminCompetitionListItemSchema) }),
});

export const marketPreviewResponseSchema = z.object({
  data: z.object({
    /** Candles of `bucketMinutes` each, for the whole competition. */
    bucketMinutes: z.number().int(),
    candles: z.array(
      z.object({ t: z.number(), o: z.number(), h: z.number(), l: z.number(), c: z.number() }),
    ),
    timeline: z.array(
      z.object({ kind: scenarioKindSchema, startsAt: z.number(), endsAt: z.number() }),
    ),
    totalMarketMinutes: z.number().int(),
  }),
});

export const behaviourFindingSchema = z.object({
  key: z.enum([
    "revenge_trading",
    "overtrading",
    "holding_losers",
    "moving_stops",
    "risk_consistency",
    "rule_discipline",
    "shock_reaction",
  ]),
  level: z.enum(["good", "watch", "concern", "not_enough_data"]),
  summary: z.string(),
  figures: z.record(z.string(), z.number().nullable()),
});

export const behaviourReportSchema = z.object({
  findings: z.array(behaviourFindingSchema),
  disciplineScore: z.number().nullable(),
});

export const accountMetricsSchema = z.object({
  finalEquity: z.number(),
  profit: z.number(),
  returnPercent: z.number(),
  closedProfit: z.number(),
  maxDrawdownPercent: z.number(),
  returnOverDrawdown: z.number(),
  closedTrades: z.number().int(),
  countedTrades: z.number().int(),
  winRate: z.number().nullable(),
  tradingDays: z.number().int(),
  bestDayShare: z.number().nullable(),
  consistencyScore: z.number(),
  sharpe: z.number().nullable(),
  sortino: z.number().nullable(),
  ruleBreaks: z.number().int(),
  ruleScore: z.number(),
  // Trading style. Results saved before these were added read as empty.
  averageWin: z.number().nullable().default(null),
  averageLoss: z.number().nullable().default(null),
  averageHoldMinutes: z.number().nullable().default(null),
  longestWinStreak: z.number().int().default(0),
  longestLossStreak: z.number().int().default(0),
  bestTrade: z.number().nullable().default(null),
  worstTrade: z.number().nullable().default(null),
  buyShare: z.number().nullable().default(null),
});

export const adminParticipantSchema = z.object({
  id: z.uuid(),
  membershipId: z.uuid(),
  nickname: z.string(),
  displayName: z.string().nullable(),
  status: participantStatusSchema,
  entrySource: z.enum(["free", "included", "paid", "staff"]),
  joinedAt: z.iso.datetime(),
  lastTradedAt: z.iso.datetime().nullable(),
  rank: z.number().int().nullable(),
  score: z.number().nullable(),
  qualified: z.boolean().nullable(),
  qualificationReasons: z.array(z.string()),
  metrics: accountMetricsSchema.nullable(),
  behaviour: behaviourReportSchema.nullable(),
  judgedScore: z.number().nullable(),
  judgedNote: z.string().nullable(),
  reflection: z.string().nullable(),
  flaggedForReview: z.boolean(),
  reviewNote: z.string().nullable(),
  disqualifiedReason: z.string().nullable(),
  teamKey: z.string().nullable(),
  awards: z.array(
    z.object({
      key: awardKeySchema,
      place: z.number().int().nullable(),
      certificateId: z.uuid().nullable(),
      badgeAwardId: z.uuid().nullable(),
    }),
  ),
});

export const adminParticipantListResponseSchema = z.object({
  data: z.object({ items: z.array(adminParticipantSchema) }),
});

export const adminParticipantReviewBodySchema = z
  .object({
    flaggedForReview: z.boolean().optional(),
    reviewNote: optionalText(4000).optional(),
    judgedScore: z.number().min(0).max(100).nullable().optional(),
    judgedNote: optionalText(4000).optional(),
    disqualify: z
      .object({ reason: z.string().trim().min(1, { error: "Give a reason." }).max(1000) })
      .strict()
      .nullable()
      .optional(),
    reinstate: z.boolean().optional(),
    /** Moves the entry to another team, or out of every team with null. */
    teamKey: teamKeySchema.nullable().optional(),
  })
  .strict();

export const adminParticipantResponseSchema = z.object({ data: adminParticipantSchema });

/* ------------------------------------------------------------------------ */
/* Learner requests and responses                                           */
/* ------------------------------------------------------------------------ */

export const ELIGIBILITY_VALUES = [
  "can_join",
  "joined",
  "not_open_yet",
  "registration_closed",
  "full",
  "needs_course_or_plan",
  "needs_purchase",
  /** Paid, and waiting for the payment service to confirm. */
  "payment_pending",
  "ended",
] as const;

export const learnerCompetitionSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  summary: z.string().nullable(),
  coverImageUrl: z.string().nullable(),
  status: competitionStatusSchema,
  entryType: entryTypeSchema,
  priceCents: z.number().int().nullable(),
  currency: z.string().nullable(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  registrationOpensAt: z.iso.datetime().nullable(),
  registrationClosesAt: z.iso.datetime().nullable(),
  participants: z.number().int(),
  eligibility: z.enum(ELIGIBILITY_VALUES),
  myEntry: z
    .object({
      participantId: z.uuid(),
      nickname: z.string(),
      status: participantStatusSchema,
      rank: z.number().int().nullable(),
      teamKey: z.string().nullable(),
    })
    .nullable(),
  /** The top places, once the results are confirmed; empty before that. */
  podium: z.array(z.object({ place: z.number().int(), name: z.string() })),
});

export const learnerCompetitionListResponseSchema = z.object({
  data: z.object({ items: z.array(learnerCompetitionSummarySchema) }),
});

export const learnerCompetitionDetailSchema = learnerCompetitionSummarySchema.extend({
  description: z.string().nullable(),
  marketHours: marketHoursSchema,
  rules: tradingRulesSchema,
  qualification: qualificationSchema,
  rankingMethod: rankingMethodSchema,
  tieBreak: tieBreakSchema,
  awards: awardsSettingsSchema,
  learning: learningSettingsSchema,
  spread: z.number(),
  minAge: z.number().int(),
  lateJoining: z.boolean(),
  reviewHours: z.number().int(),
  refundPolicy: z.string().nullable(),
  /** The teams, when this is a team competition. */
  teams: z
    .object({
      learnersChoose: z.boolean(),
      ranking: teamRankingSchema,
      minMembers: z.number().int(),
      podiumPlaces: z.number().int(),
      list: z.array(z.object({ key: z.string(), name: z.string(), members: z.number().int() })),
    })
    .nullable(),
  /** Questions about the rules, answered before joining when the academy turns the quiz on. */
  rulesQuiz: z.array(z.object({ question: z.string(), options: z.array(z.string()) })).nullable(),
});

export const learnerCompetitionDetailResponseSchema = z.object({
  data: learnerCompetitionDetailSchema,
});

export const joinCompetitionBodySchema = z
  .object({
    nickname: z
      .string()
      .trim()
      .min(2, { error: "Use at least 2 characters." })
      .max(30, { error: "Keep your nickname under 30 characters." })
      .regex(/^[\p{L}\p{N} _.-]+$/u, {
        error: "Use letters, numbers, spaces, dots, dashes or underscores.",
      }),
    acceptRules: z.literal(true, { error: "Accept the rules to join." }),
    /** Answers to the rules quiz, when the competition has one. */
    quizAnswers: z.array(z.number().int().min(0).max(3)).max(10).optional(),
    /** The team to join, in a team competition where learners choose. */
    teamKey: teamKeySchema.nullable().optional(),
  })
  .strict();

/** Paying for a paid competition: the join details travel with the order and the entry is made once it is paid. */
export const competitionCheckoutBodySchema = joinCompetitionBodySchema.safeExtend({
  successUrl: z.url().max(2048),
  cancelUrl: z.url().max(2048),
});

export const competitionCheckoutResponseSchema = z.object({
  data: z.object({
    paymentOrderId: z.uuid(),
    checkoutUrl: z.url().nullable(),
    clientCheckout: z
      .object({
        provider: z.literal("razorpay"),
        keyId: z.string().min(1),
        orderId: z.string().min(1),
        amountCents: z.number().int().nonnegative(),
        currency: z.string().length(3),
        name: z.string().min(1),
        description: z.string().optional(),
      })
      .nullable(),
    priceCents: z.number().int(),
    taxCents: z.number().int(),
    totalCents: z.number().int(),
    currency: z.string(),
  }),
});

export const sideSchema = z.enum(["buy", "sell"]);

const priceField = z.number().positive().max(10_000_000).nullable();

export const placeOrderBodySchema = z
  .object({
    side: sideSchema,
    lots: z.number().min(0.01).max(1000),
    stopLoss: priceField.default(null),
    takeProfit: priceField.default(null),
    note: optionalText(500),
  })
  .strict();

export const modifyPositionBodySchema = z
  .object({ stopLoss: priceField, takeProfit: priceField })
  .strict();

export const reflectionBodySchema = z
  .object({
    reflection: z.string().trim().min(20, { error: "Write at least a few sentences." }).max(8000),
  })
  .strict();

export const reflectionResponseSchema = z.object({ data: z.object({ reflection: z.string() }) });

export const positionSchema = z.object({
  id: z.string(),
  side: sideSchema,
  lots: z.number(),
  entryPrice: z.number(),
  stopLoss: z.number().nullable(),
  takeProfit: z.number().nullable(),
  openedAt: z.number().nullable(),
  note: z.string().nullable(),
  profit: z.number(),
});

export const closedTradeSchema = z.object({
  id: z.string(),
  side: sideSchema,
  lots: z.number(),
  entryPrice: z.number(),
  exitPrice: z.number(),
  openedAt: z.number().nullable(),
  closedAt: z.number().nullable(),
  profit: z.number(),
  reason: z.enum([
    "manual",
    "stop_loss",
    "take_profit",
    "daily_loss_limit",
    "overall_loss_limit",
    "stop_out",
    "market_break",
    "competition_end",
  ]),
  note: z.string().nullable(),
});

export const marketStateSchema = z.object({
  phase: z.enum(["before_start", "open", "break", "ended"]),
  /** Wall-clock milliseconds. */
  serverTime: z.number(),
  nextOpensAt: z.number().nullable(),
  closesAt: z.number().nullable(),
  quote: z.object({ bid: z.number(), ask: z.number(), mid: z.number() }).nullable(),
  /** One-minute candles up to now; `t` is the candle's wall-clock start in milliseconds. */
  candles: z.array(
    z.object({ t: z.number(), o: z.number(), h: z.number(), l: z.number(), c: z.number() }),
  ),
});

export const accountSchema = z.object({
  participantId: z.uuid(),
  nickname: z.string(),
  status: participantStatusSchema,
  day: z.number().int(),
  balance: z.number(),
  equity: z.number(),
  usedMargin: z.number(),
  freeMargin: z.number(),
  startingBalance: z.number(),
  dayStartEquity: z.number(),
  maxDrawdownPercent: z.number(),
  tradesToday: z.number().int(),
  positions: z.array(positionSchema),
  recentTrades: z.array(closedTradeSchema),
  market: marketStateSchema,
  rules: tradingRulesSchema,
  spread: z.number(),
});

export const accountResponseSchema = z.object({ data: accountSchema });

/** A refused order still comes back with the account: refusals are part of the behaviour report. */
export const orderResultResponseSchema = z.object({
  data: z.object({
    account: accountSchema,
    rejection: z.object({ code: z.string(), message: z.string() }).nullable(),
  }),
});

export const leaderboardRowSchema = z.object({
  rank: z.number().int().nullable(),
  participantId: z.uuid(),
  name: z.string(),
  isMe: z.boolean(),
  status: participantStatusSchema,
  qualified: z.boolean(),
  score: z.number().nullable(),
  returnPercent: z.number().nullable(),
  maxDrawdownPercent: z.number().nullable(),
  trades: z.number().int().nullable(),
  winRate: z.number().nullable(),
  averageWin: z.number().nullable(),
  averageLoss: z.number().nullable(),
  averageHoldMinutes: z.number().nullable(),
  longestWinStreak: z.number().int().nullable(),
  longestLossStreak: z.number().int().nullable(),
  bestTrade: z.number().nullable(),
  /** The trader's team name, in a team competition. */
  team: z.string().nullable(),
});

export const teamStandingSchema = z.object({
  key: z.string(),
  name: z.string(),
  place: z.number().int().nullable(),
  members: z.number().int(),
  counted: z.number().int(),
  averageScore: z.number().nullable(),
  /** Shown once the competition has ended. */
  averageDiscipline: z.number().nullable(),
  isMine: z.boolean(),
});

export const leaderboardResponseSchema = z.object({
  data: z.object({
    status: competitionStatusSchema,
    /** "provisional" until the admin confirms the results. */
    results: z.enum(["live", "provisional", "final", "hidden"]),
    computedAt: z.iso.datetime().nullable(),
    rankingMethod: rankingMethodSchema,
    columns: z.array(z.enum(LEADERBOARD_COLUMN_VALUES)),
    rows: z.array(leaderboardRowSchema),
    me: leaderboardRowSchema.nullable(),
    podium: z.array(z.object({ place: z.number().int(), name: z.string() })),
    /** Team standings, in a team competition. */
    teams: z
      .object({
        ranking: teamRankingSchema,
        minMembers: z.number().int(),
        podiumPlaces: z.number().int(),
        rows: z.array(teamStandingSchema),
      })
      .nullable(),
  }),
});

export const RECORD_KEY_VALUES = [
  "discipline_score",
  "risk_adjusted",
  "smallest_drop",
  "win_streak",
  "podium_finishes",
  "rule_perfect_finishes",
  "competitions_finished",
] as const;

/**
 * The academy's notable records across confirmed competitions. There are
 * deliberately no profit or return records: they would reward the biggest gamble.
 */
export const competitionRecordsResponseSchema = z.object({
  data: z.object({
    records: z.array(
      z.object({
        key: z.enum(RECORD_KEY_VALUES),
        value: z.number(),
        holder: z.string(),
        isMe: z.boolean(),
        /** The competition it was set in; null for records added up across competitions. */
        competitionId: z.uuid().nullable(),
        competitionTitle: z.string().nullable(),
        achievedAt: z.iso.datetime(),
        /** The learner's own best for this record, when they have one. */
        myBest: z.number().nullable(),
      }),
    ),
    competitionsCounted: z.number().int(),
  }),
});

/** One trader's figures, opened from their leaderboard row. */
export const traderStatsResponseSchema = z.object({
  data: z.object({
    participantId: z.uuid(),
    name: z.string(),
    isMe: z.boolean(),
    rank: z.number().int().nullable(),
    status: participantStatusSchema,
    qualified: z.boolean(),
    startingBalance: z.number(),
    equity: z.number().nullable(),
    profit: z.number().nullable(),
    returnPercent: z.number().nullable(),
    maxDrawdownPercent: z.number().nullable(),
    trades: z.number().int().nullable(),
    winRate: z.number().nullable(),
    tradingDays: z.number().int().nullable(),
    averageWin: z.number().nullable(),
    averageLoss: z.number().nullable(),
    averageHoldMinutes: z.number().nullable(),
    longestWinStreak: z.number().int().nullable(),
    longestLossStreak: z.number().int().nullable(),
    bestTrade: z.number().nullable(),
    worstTrade: z.number().nullable(),
    buyShare: z.number().nullable(),
    team: z.string().nullable(),
    /** Shown once the competition has ended. */
    disciplineScore: z.number().nullable(),
    /** Shown once the results are confirmed. */
    awards: z.array(z.object({ key: awardKeySchema, place: z.number().int().nullable() })),
  }),
});

export const myReportResponseSchema = z.object({
  data: z.object({
    metrics: accountMetricsSchema,
    qualified: z.boolean(),
    qualificationReasons: z.array(z.string()),
    rank: z.number().int().nullable(),
    behaviour: behaviourReportSchema,
    awards: z.array(
      z.object({
        key: awardKeySchema,
        place: z.number().int().nullable(),
        certificatePending: z.boolean(),
      }),
    ),
    reflection: z.string().nullable(),
    /** How the learner's team did, in a team competition. */
    team: teamStandingSchema.nullable(),
    mentorReview: z
      .object({ score: z.number().nullable(), feedback: z.string().nullable() })
      .nullable(),
  }),
});

/** A full settings set from a template, for the admin form's starting point. */
export function settingsFromTemplate(
  key: CompetitionTemplateKey,
  overrides: { title: string; startsAt: string; entryType?: "free" | "included" | "paid" },
): CompetitionSettingsInput {
  const { days, market, ...rest } = COMPETITION_TEMPLATES[key].settings;
  const endsAt = new Date(Date.parse(overrides.startsAt) + days * 86_400_000).toISOString();
  return {
    ...rest,
    title: overrides.title,
    startsAt: overrides.startsAt,
    endsAt,
    entryType: overrides.entryType ?? "free",
    market: { ...market, scenarios: suggestedScenarios(days * 1440) },
  };
}
