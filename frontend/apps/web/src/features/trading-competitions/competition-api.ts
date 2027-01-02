import type { CompetitionSettingsInput } from "@atlas/contracts/trading-competitions/trading-competitions.schemas";
import { clientApi } from "../../lib/client-api";
import type {
  AccountResponse,
  AdminCompetitionResponse,
  AdminParticipantListResponse,
  AdminParticipantResponse,
  CompetitionCheckoutResponse,
  CompetitionStatusResponse,
  LeaderboardResponse,
  MarketPreviewResponse,
  OrderResultResponse,
  ReflectionResponse,
  TraderStatsResponse,
} from "./competition-types";

/**
 * Browser calls for trading competitions. Paths are written out in full at
 * each call so the API closure check can see which route each one uses.
 */

const id = (value: string) => encodeURIComponent(value);

/* Admin ------------------------------------------------------------------ */

export function createCompetition(settings: CompetitionSettingsInput) {
  return clientApi.post<AdminCompetitionResponse>(
    "/api/v1/trading-competitions",
    { settings },
    "trading-competition-create",
    { successMessage: "Competition created" },
  );
}

export function updateCompetition(competitionId: string, settings: CompetitionSettingsInput) {
  return clientApi.put<AdminCompetitionResponse>(
    `/api/v1/trading-competitions/${id(competitionId)}`,
    { settings },
    "trading-competition-update",
    { successMessage: "Changes saved" },
  );
}

export type CompetitionStatusAction =
  | "publish"
  | "unpublish"
  | "cancel"
  | "finalise"
  | "recompute"
  | "issue_awards";

export function changeCompetitionStatus(competitionId: string, action: CompetitionStatusAction) {
  return clientApi.post<CompetitionStatusResponse>(
    `/api/v1/trading-competitions/${id(competitionId)}/status`,
    { action },
    `trading-competition-${action}`,
  );
}

export function getMarketPreview(competitionId: string) {
  return clientApi.get<MarketPreviewResponse>(
    `/api/v1/trading-competitions/${id(competitionId)}/market-preview`,
  );
}

export function listParticipants(competitionId: string) {
  return clientApi.get<AdminParticipantListResponse>(
    `/api/v1/trading-competitions/${id(competitionId)}/participants`,
  );
}

export type ParticipantReviewInput = {
  flaggedForReview?: boolean;
  reviewNote?: string | null;
  judgedScore?: number | null;
  judgedNote?: string | null;
  disqualify?: { reason: string } | null;
  reinstate?: boolean;
  teamKey?: string | null;
};

export function reviewParticipant(
  competitionId: string,
  participantId: string,
  input: ParticipantReviewInput,
) {
  return clientApi.put<AdminParticipantResponse>(
    `/api/v1/trading-competitions/${id(competitionId)}/participants/${id(participantId)}`,
    input,
    "trading-competition-review",
    { successMessage: "Saved" },
  );
}

/* Learner ---------------------------------------------------------------- */

export type JoinInput = {
  nickname: string;
  acceptRules: true;
  quizAnswers?: number[] | undefined;
  teamKey?: string | null | undefined;
};

export function joinCompetition(competitionId: string, input: JoinInput) {
  return clientApi.post<AccountResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/join`,
    input,
    "trading-competition-join",
    { successMessage: "You're in" },
  );
}

/** Same body, same key: a retry of the same checkout reuses the order it made. */
export function startCompetitionCheckout(
  competitionId: string,
  input: JoinInput & { successUrl: string; cancelUrl: string },
  idempotencyKey: string,
) {
  return clientApi.postWithKey<CompetitionCheckoutResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/checkout`,
    input,
    idempotencyKey,
  );
}

export function getMyAccount(competitionId: string) {
  return clientApi.get<AccountResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/account`,
  );
}

export type OrderInput = {
  side: "buy" | "sell";
  lots: number;
  stopLoss: number | null;
  takeProfit: number | null;
  note: string | null;
};

export function placeOrder(competitionId: string, input: OrderInput) {
  return clientApi.post<OrderResultResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/orders`,
    input,
    "trading-competition-order",
  );
}

export function modifyPosition(
  competitionId: string,
  positionId: string,
  input: { stopLoss: number | null; takeProfit: number | null },
) {
  return clientApi.put<OrderResultResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/positions/${id(positionId)}`,
    input,
    "trading-competition-modify",
  );
}

export function closePosition(competitionId: string, positionId: string) {
  return clientApi.post<OrderResultResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/positions/${id(positionId)}/close`,
    null,
    "trading-competition-close",
  );
}

export function getLeaderboard(competitionId: string) {
  return clientApi.get<LeaderboardResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/leaderboard`,
  );
}

export function getTraderStats(competitionId: string, participantId: string) {
  return clientApi.get<TraderStatsResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/leaderboard/${id(participantId)}`,
  );
}

export function saveReflection(competitionId: string, reflection: string) {
  return clientApi.put<ReflectionResponse>(
    `/api/v1/me/trading-competitions/${id(competitionId)}/reflection`,
    { reflection },
    "trading-competition-reflection",
    { successMessage: "Reflection saved" },
  );
}
