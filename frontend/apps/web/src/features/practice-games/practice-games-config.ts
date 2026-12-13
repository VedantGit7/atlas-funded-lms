import type { LucideIcon } from "lucide-react";
import { BrainCircuit, Layers, Puzzle, RectangleHorizontal } from "lucide-react";
import type { PracticeGame } from "@atlas/contracts/practice-games/practice-games.schemas";
import type { ImportTemplateType } from "@atlas/contracts/item-registry/item-import.contract";

export type PracticeGameConfig = {
  game: PracticeGame;
  name: string;
  /** What learners do, in one line. */
  summary: string;
  /** What one row of the template becomes. */
  rowNoun: { one: string; many: string };
  template: ImportTemplateType;
  /** The games learners pick in Practice that use these questions. */
  learnerGames: string;
  icon: LucideIcon;
};

/** The games in Studio › Practice games, in the order learners see them. */
export const PRACTICE_GAME_CONFIGS: readonly PracticeGameConfig[] = [
  {
    game: "swipe",
    name: "Swipe",
    summary: "True or false statements. Learners swipe right for true and left for false.",
    rowNoun: { one: "card", many: "cards" },
    template: "swipe",
    learnerGames: "Swipe",
    icon: Layers,
  },
  {
    game: "flashcards",
    name: "Flashcards",
    summary:
      "A term or question on the front and the answer on the back. Learners flip and say if they knew it.",
    rowNoun: { one: "card", many: "cards" },
    template: "flashcard",
    learnerGames: "Flashcards",
    icon: RectangleHorizontal,
  },
  {
    game: "quiz",
    name: "Learn and Test",
    summary:
      "Multiple choice and true or false questions. Learn shows the answer after each one; Test is timed and marked at the end.",
    rowNoun: { one: "question", many: "questions" },
    template: "practice_quiz",
    learnerGames: "Learn and Test",
    icon: BrainCircuit,
  },
  {
    game: "match",
    name: "Match",
    summary: "Learners pair each item on the left with its match on the right.",
    rowNoun: { one: "question", many: "questions" },
    template: "matching",
    learnerGames: "Match",
    icon: Puzzle,
  },
];

export function practiceGameConfig(game: string): PracticeGameConfig | null {
  return PRACTICE_GAME_CONFIGS.find((config) => config.game === game) ?? null;
}

export function requirePracticeGameConfig(game: PracticeGame): PracticeGameConfig {
  const config = practiceGameConfig(game);
  if (!config) throw new Error(`Unknown practice game: ${game}`);
  return config;
}

export function countLabel(count: number, noun: { one: string; many: string }): string {
  return `${count.toLocaleString("en")} ${count === 1 ? noun.one : noun.many}`;
}
