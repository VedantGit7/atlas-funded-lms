import { serverApi } from "../../lib/server-api";
import type {
  AccountResponse,
  AdminCompetitionListResponse,
  AdminCompetitionResponse,
  AdminParticipantListResponse,
  CompetitionRecordsResponse,
  LeaderboardResponse,
  LearnerCompetitionDetailResponse,
  LearnerCompetitionListResponse,
  MyReportResponse,
} from "../../features/trading-competitions/competition-types";

const id = (value: string) => encodeURIComponent(value);

/** Server-side reads for the trading competition pages. */
export const tradingCompetitionsServerApi = {
  listMine(): Promise<LearnerCompetitionListResponse> {
    return serverApi.get<LearnerCompetitionListResponse>("/api/v1/me/trading-competitions");
  },

  getRecords(): Promise<CompetitionRecordsResponse> {
    return serverApi.get<CompetitionRecordsResponse>("/api/v1/me/trading-competitions/records");
  },

  getMine(competitionId: string): Promise<LearnerCompetitionDetailResponse> {
    return serverApi.get<LearnerCompetitionDetailResponse>(
      `/api/v1/me/trading-competitions/${id(competitionId)}`,
    );
  },

  getMyAccount(competitionId: string): Promise<AccountResponse> {
    return serverApi.get<AccountResponse>(
      `/api/v1/me/trading-competitions/${id(competitionId)}/account`,
    );
  },

  getLeaderboard(competitionId: string): Promise<LeaderboardResponse> {
    return serverApi.get<LeaderboardResponse>(
      `/api/v1/me/trading-competitions/${id(competitionId)}/leaderboard`,
    );
  },

  getMyReport(competitionId: string): Promise<MyReportResponse> {
    return serverApi.get<MyReportResponse>(
      `/api/v1/me/trading-competitions/${id(competitionId)}/report`,
    );
  },

  listForAdmin(): Promise<AdminCompetitionListResponse> {
    return serverApi.get<AdminCompetitionListResponse>("/api/v1/trading-competitions");
  },

  getForAdmin(competitionId: string): Promise<AdminCompetitionResponse> {
    return serverApi.get<AdminCompetitionResponse>(
      `/api/v1/trading-competitions/${id(competitionId)}`,
    );
  },

  listParticipants(competitionId: string): Promise<AdminParticipantListResponse> {
    return serverApi.get<AdminParticipantListResponse>(
      `/api/v1/trading-competitions/${id(competitionId)}/participants`,
    );
  },
};
