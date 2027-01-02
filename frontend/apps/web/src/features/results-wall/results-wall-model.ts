/** The results wall (competitor plan #17): labels shared by its three screens. */

export type ResultKind = "challenge_passed" | "funded" | "payout" | "milestone" | "other";
export type NameDisplay = "full" | "first_name" | "initials" | "anonymous";

export const RESULT_KINDS: ReadonlyArray<{ value: ResultKind; label: string }> = [
  { value: "challenge_passed", label: "Passed a challenge" },
  { value: "funded", label: "Got funded" },
  { value: "payout", label: "First payout" },
  { value: "milestone", label: "Milestone" },
  { value: "other", label: "Other result" },
];

export const NAME_DISPLAYS: ReadonlyArray<{ value: NameDisplay; label: string }> = [
  { value: "first_name", label: "First name" },
  { value: "initials", label: "Initials" },
  { value: "full", label: "Full name" },
  { value: "anonymous", label: "No name" },
];

export function kindLabel(kind: string): string {
  return RESULT_KINDS.find((entry) => entry.value === kind)?.label ?? "Result";
}

/** The name as the wall shows it; matches the API's shownNameOf. */
export function shownNameOf(fullName: string | null, mode: NameDisplay): string {
  const words = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (mode === "anonymous" || words.length === 0) return "A learner";
  if (mode === "full") return words.join(" ");
  if (mode === "first_name") return words[0] ?? "A learner";
  return words.map((word) => `${word.charAt(0).toUpperCase()}.`).join(" ");
}

export const RESULTS_DISCLAIMER =
  "These are individual learners' own results, checked by the academy. Trading carries risk, results vary, and past results don't promise future ones.";
