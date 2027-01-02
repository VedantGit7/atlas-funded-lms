import type { FormField } from "./marketing-forms.repository";

/**
 * What a lead form's answers say about the person (competitor plan #4): the
 * tags their choices carry, and whether they asked to be called back. Kept on
 * the contact, so the team can filter by tag and work through a call list.
 */

export type ContactFollowUp = {
  status: "open" | "done";
  requestedAt: string;
  doneAt: string | null;
};

export type LeadMetadata = {
  tags: string[];
  followUp: ContactFollowUp | null;
  lastAnswers: Record<string, unknown>;
};

function picked(answer: unknown): string[] {
  if (typeof answer === "string") return [answer];
  if (Array.isArray(answer))
    return answer.filter((value): value is string => typeof value === "string");
  return [];
}

/** The tags and call-back request in one submission's answers. */
export function leadSignalsOf(
  fields: FormField[],
  answers: Record<string, unknown>,
): { tags: string[]; wantsCallBack: boolean } {
  const tags = new Set<string>();
  let wantsCallBack = false;
  for (const field of fields) {
    const choices = picked(answers[field.key]);
    for (const choice of choices) {
      const tag = field.optionTags?.[choice]?.trim();
      if (tag) tags.add(tag);
      if (field.followUpOptions?.includes(choice)) wantsCallBack = true;
    }
  }
  return { tags: [...tags], wantsCallBack };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The lead fields stored on a contact, tolerant of older contacts without them. */
export function readLeadMetadata(metadata: unknown): LeadMetadata {
  const record = asRecord(metadata);
  const tags = Array.isArray(record["tags"])
    ? record["tags"].filter((tag): tag is string => typeof tag === "string" && tag.trim() !== "")
    : [];
  const rawFollowUp = asRecord(record["followUp"]);
  const status = rawFollowUp["status"];
  const requestedAt = rawFollowUp["requestedAt"];
  const doneAt = rawFollowUp["doneAt"];
  const followUp: ContactFollowUp | null =
    (status === "open" || status === "done") && typeof requestedAt === "string"
      ? { status, requestedAt, doneAt: typeof doneAt === "string" ? doneAt : null }
      : null;
  return { tags, followUp, lastAnswers: asRecord(record["lastAnswers"]) };
}

/**
 * A contact's metadata after a new submission: tags add up across forms, and a
 * new call-back request reopens a call the team already made.
 */
export function mergeLeadMetadata(
  existing: unknown,
  submission: {
    answers: Record<string, unknown>;
    kind: string;
    tags: string[];
    wantsCallBack: boolean;
  },
  now: Date = new Date(),
): Record<string, unknown> {
  const before = readLeadMetadata(existing);
  const tags = [...new Set([...before.tags, ...submission.tags])].slice(0, 50);
  const followUp: ContactFollowUp | null = submission.wantsCallBack
    ? before.followUp?.status === "open"
      ? before.followUp
      : { status: "open", requestedAt: now.toISOString(), doneAt: null }
    : before.followUp;
  return {
    ...asRecord(existing),
    lastAnswers: submission.answers,
    kind: submission.kind,
    tags,
    followUp,
  };
}
