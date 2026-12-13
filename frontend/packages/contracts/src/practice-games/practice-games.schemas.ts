import { z } from "zod";

/**
 * Practice games (owner, 11 Dec 2026): Studio uploads questions straight into
 * a game. Each upload becomes a practice set, a published deck the learners
 * play; Learn and Test share the Quiz set.
 */
export const PRACTICE_GAMES = ["swipe", "flashcards", "quiz", "match"] as const;
export const practiceGameSchema = z.enum(PRACTICE_GAMES);
export type PracticeGame = z.infer<typeof practiceGameSchema>;

/** The question types each game's sets hold. */
export const PRACTICE_GAME_ITEM_TYPES: Record<PracticeGame, readonly string[]> = {
  swipe: ["swipe"],
  flashcards: ["flashcard"],
  quiz: ["mcq_single", "true_false"],
  match: ["matching"],
};

/** The upload template each game uses. */
export const PRACTICE_GAME_TEMPLATES: Record<PracticeGame, string> = {
  swipe: "swipe",
  flashcards: "flashcard",
  quiz: "practice_quiz",
  match: "matching",
};

export const PRACTICE_SET_TITLE_MAX = 120;
export const PRACTICE_SET_MAX_QUESTIONS = 5_000;

const IdSchema = z.uuid();

export const CreatePracticeSetBodySchema = z
  .object({
    game: practiceGameSchema,
    title: z.string().trim().min(1).max(PRACTICE_SET_TITLE_MAX),
    courseId: IdSchema.nullable(),
    itemIds: z.array(IdSchema).min(1).max(PRACTICE_SET_MAX_QUESTIONS),
    /** False keeps the set off, to preview it before learners see it. Live by default. */
    live: z.boolean().optional(),
  })
  .strict();

export const UpdatePracticeSetBodySchema = z
  .object({
    title: z.string().trim().min(1).max(PRACTICE_SET_TITLE_MAX).optional(),
    courseId: IdSchema.nullable().optional(),
    live: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: "Nothing to change." });

/** More uploaded questions for a set that already exists. */
export const AddPracticeSetQuestionsBodySchema = z
  .object({
    itemIds: z.array(IdSchema).min(1).max(PRACTICE_SET_MAX_QUESTIONS),
  })
  .strict();

export const practiceSetSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  game: practiceGameSchema,
  courseId: z.uuid().nullable(),
  courseTitle: z.string().nullable(),
  /** Learners see the set only while it is live. */
  live: z.boolean(),
  questionCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  /** How learners have done on the set's questions, from every practice answer. */
  stats: z.object({
    learners: z.number().int().nonnegative(),
    answers: z.number().int().nonnegative(),
    correct: z.number().int().nonnegative(),
  }),
});

export const practiceGameSummarySchema = z.object({
  game: practiceGameSchema,
  setCount: z.number().int().nonnegative(),
  liveQuestionCount: z.number().int().nonnegative(),
});

export const practiceGamesResponseSchema = z.object({
  data: z.object({
    games: z.array(practiceGameSummarySchema),
    sets: z.array(practiceSetSchema),
    courses: z.array(z.object({ id: z.uuid(), title: z.string() })),
  }),
});

export const practiceSetResponseSchema = z.object({
  data: practiceSetSchema,
});

/** A set's questions as learners get them, for the Studio preview. */
export const practiceSetQuestionSchema = z.object({
  id: z.uuid(),
  itemTypeKey: z.string(),
  stem: z.string(),
  answerKeyJson: z.record(z.string(), z.unknown()),
  options: z.array(
    z.object({
      id: z.uuid(),
      optionJson: z.unknown(),
      isCorrect: z.boolean().nullable(),
      position: z.number().int(),
    }),
  ),
  /** Learners' answers to this question so far, for spotting the hard ones. */
  answers: z.number().int().nonnegative(),
  correct: z.number().int().nonnegative(),
});

export const practiceSetQuestionsResponseSchema = z.object({
  data: z.object({
    set: practiceSetSchema,
    questions: z.array(practiceSetQuestionSchema),
  }),
});

export const practiceSetAddQuestionsResponseSchema = z.object({
  data: z.object({
    set: practiceSetSchema,
    /** Questions added; ones already in the set are skipped. */
    added: z.number().int().nonnegative(),
  }),
});

export const practiceSetDeleteResponseSchema = z.object({
  data: z.object({
    id: z.uuid(),
    deleted: z.literal(true),
    /** Questions deleted with the set. */
    questionsDeleted: z.number().int().nonnegative(),
    /** Questions kept in the bank: learners have answered them, or other sets or quizzes use them. */
    questionsKept: z.number().int().nonnegative(),
  }),
});

export type CreatePracticeSetBody = z.infer<typeof CreatePracticeSetBodySchema>;
export type UpdatePracticeSetBody = z.infer<typeof UpdatePracticeSetBodySchema>;
export type AddPracticeSetQuestionsBody = z.infer<typeof AddPracticeSetQuestionsBodySchema>;
export type PracticeSet = z.infer<typeof practiceSetSchema>;
