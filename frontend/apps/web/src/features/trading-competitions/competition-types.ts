import type { z } from "zod";
import type {
  accountResponseSchema,
  adminCompetitionListResponseSchema,
  adminCompetitionResponseSchema,
  adminParticipantListResponseSchema,
  adminParticipantResponseSchema,
  awardIssueSummarySchema,
  competitionCheckoutResponseSchema,
  competitionRecordsResponseSchema,
  competitionStatusResponseSchema,
  leaderboardResponseSchema,
  learnerCompetitionDetailResponseSchema,
  learnerCompetitionListResponseSchema,
  marketPreviewResponseSchema,
  myReportResponseSchema,
  orderResultResponseSchema,
  reflectionResponseSchema,
  traderStatsResponseSchema,
} from "@atlas/contracts/trading-competitions/trading-competitions.schemas";

export type {
  CompetitionSettings,
  CompetitionSettingsInput,
  CompetitionTemplateKey,
} from "@atlas/contracts/trading-competitions/trading-competitions.schemas";

export type AdminCompetitionListResponse = z.output<typeof adminCompetitionListResponseSchema>;
export type AdminCompetitionListItem = AdminCompetitionListResponse["data"]["items"][number];
export type AdminCompetitionResponse = z.output<typeof adminCompetitionResponseSchema>;
export type AdminCompetition = AdminCompetitionResponse["data"];
export type CompetitionStatusResponse = z.output<typeof competitionStatusResponseSchema>;
export type AwardIssueSummary = z.output<typeof awardIssueSummarySchema>;
export type AdminParticipantListResponse = z.output<typeof adminParticipantListResponseSchema>;
export type AdminParticipant = AdminParticipantListResponse["data"]["items"][number];
export type AdminParticipantResponse = z.output<typeof adminParticipantResponseSchema>;
export type MarketPreviewResponse = z.output<typeof marketPreviewResponseSchema>;
export type MarketPreview = MarketPreviewResponse["data"];

export type LearnerCompetitionListResponse = z.output<typeof learnerCompetitionListResponseSchema>;
export type LearnerCompetitionSummary = LearnerCompetitionListResponse["data"]["items"][number];
export type LearnerCompetitionDetailResponse = z.output<
  typeof learnerCompetitionDetailResponseSchema
>;
export type LearnerCompetitionDetail = LearnerCompetitionDetailResponse["data"];
export type Eligibility = LearnerCompetitionSummary["eligibility"];
export type AccountResponse = z.output<typeof accountResponseSchema>;
export type Account = AccountResponse["data"];
export type Position = Account["positions"][number];
export type ClosedTrade = Account["recentTrades"][number];
export type MarketState = Account["market"];
export type Candle = MarketState["candles"][number];
export type OrderResultResponse = z.output<typeof orderResultResponseSchema>;
export type LeaderboardResponse = z.output<typeof leaderboardResponseSchema>;
export type Leaderboard = LeaderboardResponse["data"];
export type LeaderboardRow = Leaderboard["rows"][number];
export type CompetitionRecordsResponse = z.output<typeof competitionRecordsResponseSchema>;
export type CompetitionRecord = CompetitionRecordsResponse["data"]["records"][number];
export type TraderStatsResponse = z.output<typeof traderStatsResponseSchema>;
export type TraderStats = TraderStatsResponse["data"];
export type MyReportResponse = z.output<typeof myReportResponseSchema>;
export type MyReport = MyReportResponse["data"];
export type ReflectionResponse = z.output<typeof reflectionResponseSchema>;
export type CompetitionCheckoutResponse = z.output<typeof competitionCheckoutResponseSchema>;
export type BehaviourFinding = MyReport["behaviour"]["findings"][number];
export type AccountMetrics = MyReport["metrics"];
export type AwardKey = MyReport["awards"][number]["key"];
