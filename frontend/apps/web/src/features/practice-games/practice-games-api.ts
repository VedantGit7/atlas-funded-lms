"use client";

import type { z } from "zod";
import { clientApi } from "../../lib/client-api";
import type {
  AddPracticeSetQuestionsBody,
  CreatePracticeSetBody,
  UpdatePracticeSetBody,
  practiceGamesResponseSchema,
  practiceSetAddQuestionsResponseSchema,
  practiceSetDeleteResponseSchema,
  practiceSetQuestionsResponseSchema,
  practiceSetResponseSchema,
} from "@atlas/contracts/practice-games/practice-games.schemas";

export type PracticeGamesResponse = z.infer<typeof practiceGamesResponseSchema>;
export type PracticeSetResponse = z.infer<typeof practiceSetResponseSchema>;
export type PracticeSetDeleteResponse = z.infer<typeof practiceSetDeleteResponseSchema>;
export type PracticeSetQuestionsResponse = z.infer<typeof practiceSetQuestionsResponseSchema>;
export type PracticeSetQuestion = PracticeSetQuestionsResponse["data"]["questions"][number];
export type PracticeSetAddQuestionsResponse = z.infer<typeof practiceSetAddQuestionsResponseSchema>;

/** Studio › Practice games (owner, 11 Dec 2026). */
export const practiceGamesApi = {
  list: () => clientApi.get<PracticeGamesResponse>("/api/v1/practice-games"),

  /** Puts uploaded questions live in a game as a new set. */
  createSet: (body: CreatePracticeSetBody) =>
    clientApi.post<PracticeSetResponse>(
      "/api/v1/practice-games/sets",
      body,
      "create-practice-set",
      {
        silent: true,
      },
    ),

  updateSet: (setId: string, body: UpdatePracticeSetBody) =>
    clientApi.patch<PracticeSetResponse>(
      `/api/v1/practice-games/sets/${setId}`,
      body,
      `update-practice-set-${setId}`,
      { silent: true },
    ),

  /** Puts more uploaded questions live in a set that already exists. */
  addQuestions: (setId: string, body: AddPracticeSetQuestionsBody) =>
    clientApi.post<PracticeSetAddQuestionsResponse>(
      `/api/v1/practice-games/sets/${setId}/questions`,
      body,
      `add-practice-set-questions-${setId}`,
      { silent: true },
    ),

  /** A set's questions with answer keys and learner results, for the preview. */
  listQuestions: (setId: string) =>
    clientApi.get<PracticeSetQuestionsResponse>(`/api/v1/practice-games/sets/${setId}/questions`),

  deleteSet: (setId: string) =>
    clientApi.delete<PracticeSetDeleteResponse>(
      `/api/v1/practice-games/sets/${setId}`,
      `delete-practice-set-${setId}`,
      undefined,
      { silent: true },
    ),
};
