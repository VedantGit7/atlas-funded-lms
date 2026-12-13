import type { GradingResultJson } from "./grading.repository";

/** The feedback as one text: the overall note, then each question's, by question number. */
export function describeGradeFeedback(
  result: Pick<GradingResultJson, "feedback" | "itemScores">,
  questionIds: readonly string[],
): string {
  const notes = (result.itemScores ?? [])
    .flatMap((mark) =>
      mark.feedback
        ? [{ index: questionIds.indexOf(mark.assessmentItemId), feedback: mark.feedback }]
        : [],
    )
    .sort((a, b) => a.index - b.index)
    .map((note) =>
      note.index < 0 ? note.feedback : `Question ${String(note.index + 1)}: ${note.feedback}`,
    );
  return [result.feedback, ...notes].filter((part) => part.trim()).join("\n\n");
}
