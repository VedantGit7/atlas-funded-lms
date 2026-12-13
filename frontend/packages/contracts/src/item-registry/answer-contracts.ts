import { z } from "zod";
import { responseToWire, responseFromWire } from "./answer-ui";
import {
  fillBlankAnswerSets,
  markFillBlank,
  matchedKeywords,
  shortAnswerKeywordRule,
} from "./answer-rules.contract";
export {
  emptyResponseState,
  responseFromWire,
  responseToWire,
  buildPreviewOptions,
} from "./answer-ui";

export const BUILTIN_ITEM_TYPE_KEYS = [
  "mcq_single",
  "mcq_multi",
  "true_false",
  "fill_blank",
  "short_answer",
  "long_answer",
  "matching",
  "ordering",
  "file_upload",
  "swipe",
  "flashcard",
] as const;

export type BuiltinItemTypeKey = (typeof BUILTIN_ITEM_TYPE_KEYS)[number];

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export type PreviewScoreKind = "correct" | "incorrect" | "manual" | "neutral";

export type PreviewScoreResult = {
  kind: PreviewScoreKind;
  title: string;
  detail: string;
};

export type ItemOptionWire = {
  id: string;
  label: string;
  isCorrect: boolean | null;
};

const uuidLike = z.string().min(1);

export const McqSingleAnswerWireSchema = z.object({
  selectedOptionId: uuidLike,
});

export const McqMultiAnswerWireSchema = z.object({
  selectedOptionIds: z.array(uuidLike).min(1),
});

export const TrueFalseAnswerWireSchema = z.object({
  value: z.boolean(),
});

export const TextValueAnswerWireSchema = z.object({
  value: z.string(),
});

export const FileUploadAnswerWireSchema = z.object({
  fileName: z.string().min(1),
  /** The confirmed file, in a real attempt (S3.4c). */
  assetReferenceId: z.string().optional(),
  sizeBytes: z.number().int().optional(),
  contentType: z.string().optional(),
});

export const MatchingAnswerWireSchema = z.object({
  pairs: z.record(z.string(), z.string()),
});

export const OrderingAnswerWireSchema = z.object({
  order: z.array(z.string()).min(1),
});

export const SwipeAnswerWireSchema = z.object({
  action: z.enum(["known", "unknown"]),
});

export const McqSingleAnswerKeySchema = z.object({
  correctOptionId: uuidLike.optional(),
});

export const McqMultiAnswerKeySchema = z.object({
  correctOptionIds: z.array(uuidLike).optional(),
});

export const TrueFalseAnswerKeySchema = z
  .object({
    value: z.boolean(),
  })
  .loose();

export const FillBlankAnswerKeySchema = z.object({
  value: z.string().optional(),
  acceptedValues: z.array(z.string()).optional(),
  /** One entry per blank when the question has several (S3.4b). */
  blanks: z.array(z.object({ acceptedValues: z.array(z.string()) }).loose()).optional(),
});

export const StructuredAnswerKeySchema = z.object({
  pairs: z.record(z.string(), z.string()).optional(),
  order: z.array(z.string()).optional(),
});

export const SwipeAnswerKeySchema = z
  .object({
    direction: z.enum(["left", "right"]),
  })
  .loose();

/** Flashcard (owner, 11 Dec 2026): the stem is the front, `back` the answer. */
export const FlashcardAnswerKeySchema = z
  .object({
    back: z.string(),
  })
  .loose();

export const ManualAnswerKeySchema = z.object({
  rubric: z.string().optional(),
  modelAnswer: z.string().optional(),
  acceptedFileTypes: z.array(z.string()).optional(),
  /** Short answer: marked automatically by these (S3.4b). */
  keywords: z.array(z.string()).optional(),
  keywordsRequired: z.number().int().optional(),
  /** Long answer: word limit (S3.4b). */
  maxWords: z.number().int().optional(),
  /** Upload question: the largest file, in MB (S3.4c). */
  maxFileSizeMb: z.number().int().optional(),
});

export type ItemResponseUiState =
  | { type: "mcq_single"; selectedOptionId: string | null }
  | { type: "mcq_multi"; selectedOptionIds: string[] }
  | { type: "true_false"; value: boolean | null }
  | { type: "fill_blank"; values: string[] }
  | { type: "short_answer"; value: string }
  | { type: "long_answer"; value: string }
  | { type: "matching"; pairs: Record<string, string> }
  | { type: "ordering"; order: string[] }
  | { type: "swipe"; action: "known" | "unknown" | null }
  | { type: "flashcard"; action: "known" | "unknown" | null }
  | {
      type: "file_upload";
      fileName: string;
      /** Set once the file is uploaded and confirmed in a real attempt (S3.4c). */
      assetReferenceId?: string | undefined;
      sizeBytes?: number | undefined;
      contentType?: string | undefined;
    };

export type ItemAnswerKeyUiState =
  | { type: "mcq_single"; correctOptionId: string | null }
  | { type: "mcq_multi"; correctOptionIds: string[] }
  | { type: "true_false"; value: boolean }
  | { type: "fill_blank"; blanks: string[][] }
  | {
      type: "short_answer";
      rubric: string;
      modelAnswer: string;
      keywords: string[];
      keywordsRequired: number | null;
    }
  | { type: "long_answer"; rubric: string; modelAnswer: string; maxWords: number | null }
  | { type: "matching"; pairs: Record<string, string> }
  | { type: "ordering"; order: string[] }
  | {
      type: "file_upload";
      rubric: string;
      acceptedFileTypes: string[];
      maxFileSizeMb: number | null;
    }
  | { type: "swipe"; direction: "left" | "right" }
  | { type: "flashcard"; back: string };

export function isBuiltinItemTypeKey(key: string): key is BuiltinItemTypeKey {
  return (BUILTIN_ITEM_TYPE_KEYS as readonly string[]).includes(key);
}

export function readAnswerKeyExplanation(raw: Record<string, unknown> | undefined): string {
  return typeof raw?.["explanation"] === "string" ? raw["explanation"] : "";
}

export function withAnswerKeyExplanation(
  key: Record<string, unknown>,
  explanation: string,
): Record<string, unknown> {
  const trimmed = explanation.trim();
  if (!trimmed) {
    const rest = { ...key };
    delete rest["explanation"];
    return rest;
  }
  return { ...key, explanation: trimmed };
}

export function defaultAnswerKeyForType(itemTypeKey: string): Record<string, unknown> {
  switch (itemTypeKey) {
    case "mcq_single":
      return { correctOptionId: "" };
    case "mcq_multi":
      return { correctOptionIds: [] };
    case "true_false":
      return { value: true };
    case "fill_blank":
      return { acceptedValues: [""] };
    case "short_answer":
    case "long_answer":
      return { rubric: "", modelAnswer: "" };
    case "matching":
      return { pairs: {} };
    case "ordering":
      return { order: [] };
    case "file_upload":
      return { rubric: "", acceptedFileTypes: [] };
    case "swipe":
      return { direction: "right" };
    case "flashcard":
      return { back: "" };
    default:
      return {};
  }
}

export function parseAnswerKeyJson(
  itemTypeKey: string,
  raw: unknown,
): ParseResult<Record<string, unknown>> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: defaultAnswerKeyForType(itemTypeKey) };
  }

  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Answer key must be a JSON object." };
  }

  const value = raw as Record<string, unknown>;
  const schema = answerKeySchemaForType(itemTypeKey);
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid answer key shape." };
  }

  return { ok: true, value: parsed.data };
}

export function parseAnswerKeyText(text: string): ParseResult<Record<string, unknown>> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: true, value: {} };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Answer key must be a JSON object." };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: "Answer key JSON is invalid." };
  }
}

function answerKeySchemaForType(itemTypeKey: string): z.ZodType<Record<string, unknown>> {
  switch (itemTypeKey) {
    case "mcq_single":
      return McqSingleAnswerKeySchema.loose();
    case "mcq_multi":
      return McqMultiAnswerKeySchema.loose();
    case "true_false":
      return TrueFalseAnswerKeySchema;
    case "fill_blank":
      return FillBlankAnswerKeySchema.loose();
    case "matching":
    case "ordering":
      return StructuredAnswerKeySchema.loose();
    case "swipe":
      return SwipeAnswerKeySchema;
    case "flashcard":
      return FlashcardAnswerKeySchema;
    case "short_answer":
    case "long_answer":
    case "file_upload":
      return ManualAnswerKeySchema.loose();
    default:
      return z.record(z.string(), z.unknown());
  }
}

export function answerKeyToUiState(
  itemTypeKey: string,
  raw: Record<string, unknown>,
): ItemAnswerKeyUiState {
  switch (itemTypeKey) {
    case "mcq_single":
      return {
        type: "mcq_single",
        correctOptionId: typeof raw["correctOptionId"] === "string" ? raw["correctOptionId"] : null,
      };
    case "mcq_multi":
      return {
        type: "mcq_multi",
        correctOptionIds: Array.isArray(raw["correctOptionIds"])
          ? raw["correctOptionIds"].filter((entry): entry is string => typeof entry === "string")
          : [],
      };
    case "true_false":
      return {
        type: "true_false",
        value: raw["value"] === false ? false : true,
      };
    case "fill_blank":
      return {
        type: "fill_blank",
        blanks: fillBlankAnswerSets(raw).map((values) => (values.length > 0 ? values : [""])),
      };
    case "short_answer":
      return {
        type: "short_answer",
        rubric: typeof raw["rubric"] === "string" ? raw["rubric"] : "",
        modelAnswer: typeof raw["modelAnswer"] === "string" ? raw["modelAnswer"] : "",
        keywords: Array.isArray(raw["keywords"])
          ? raw["keywords"].filter((entry): entry is string => typeof entry === "string")
          : [],
        keywordsRequired:
          typeof raw["keywordsRequired"] === "number" ? raw["keywordsRequired"] : null,
      };
    case "long_answer":
      return {
        type: "long_answer",
        rubric: typeof raw["rubric"] === "string" ? raw["rubric"] : "",
        modelAnswer: typeof raw["modelAnswer"] === "string" ? raw["modelAnswer"] : "",
        maxWords: typeof raw["maxWords"] === "number" ? raw["maxWords"] : null,
      };
    case "matching":
      return {
        type: "matching",
        pairs:
          raw["pairs"] && typeof raw["pairs"] === "object" && !Array.isArray(raw["pairs"])
            ? (raw["pairs"] as Record<string, string>)
            : {},
      };
    case "ordering":
      return {
        type: "ordering",
        order: Array.isArray(raw["order"])
          ? raw["order"].filter((entry): entry is string => typeof entry === "string")
          : [],
      };
    case "file_upload":
      return {
        type: "file_upload",
        rubric: typeof raw["rubric"] === "string" ? raw["rubric"] : "",
        acceptedFileTypes: Array.isArray(raw["acceptedFileTypes"])
          ? raw["acceptedFileTypes"].filter((entry): entry is string => typeof entry === "string")
          : [],
        maxFileSizeMb: typeof raw["maxFileSizeMb"] === "number" ? raw["maxFileSizeMb"] : null,
      };
    case "swipe":
      return {
        type: "swipe",
        direction: raw["direction"] === "left" ? "left" : "right",
      };
    case "flashcard":
      return { type: "flashcard", back: typeof raw["back"] === "string" ? raw["back"] : "" };
    default:
      return { type: "true_false", value: true };
  }
}

export function uiStateToAnswerKey(state: ItemAnswerKeyUiState): Record<string, unknown> {
  switch (state.type) {
    case "mcq_single":
      return state.correctOptionId ? { correctOptionId: state.correctOptionId } : {};
    case "mcq_multi":
      return { correctOptionIds: state.correctOptionIds };
    case "true_false":
      return { value: state.value };
    case "fill_blank":
      // Empty rows stay while the author types; saving drops them
      // (validateItemDefinition). One blank keeps the older key.
      return state.blanks.length <= 1
        ? { acceptedValues: state.blanks[0] ?? [""] }
        : { blanks: state.blanks.map((acceptedValues) => ({ acceptedValues })) };
    case "short_answer":
      return {
        rubric: state.rubric,
        modelAnswer: state.modelAnswer,
        ...(state.keywords.length > 0 ? { keywords: state.keywords } : {}),
        ...(state.keywords.length > 0 && state.keywordsRequired != null
          ? { keywordsRequired: state.keywordsRequired }
          : {}),
      };
    case "long_answer":
      return {
        rubric: state.rubric,
        modelAnswer: state.modelAnswer,
        ...(state.maxWords != null ? { maxWords: state.maxWords } : {}),
      };
    case "matching":
      return { pairs: state.pairs };
    case "ordering":
      return { order: state.order };
    case "file_upload":
      return {
        rubric: state.rubric,
        acceptedFileTypes: state.acceptedFileTypes,
        ...(state.maxFileSizeMb != null ? { maxFileSizeMb: state.maxFileSizeMb } : {}),
      };
    case "swipe":
      return { direction: state.direction };
    case "flashcard":
      return { back: state.back };
  }
}

export function isResponseComplete(
  itemTypeKey: string,
  wire: Record<string, unknown> | null,
): boolean {
  return responseToWire(responseFromWire(itemTypeKey, wire)) !== null;
}

export function isManualGradingType(itemTypeKey: string): boolean {
  return (
    itemTypeKey === "short_answer" || itemTypeKey === "long_answer" || itemTypeKey === "file_upload"
  );
}

export function supportsAutoCheck(itemTypeKey: string): boolean {
  return (
    itemTypeKey === "mcq_single" ||
    itemTypeKey === "mcq_multi" ||
    itemTypeKey === "true_false" ||
    itemTypeKey === "fill_blank" ||
    itemTypeKey === "matching" ||
    itemTypeKey === "ordering" ||
    itemTypeKey === "swipe" ||
    itemTypeKey === "flashcard"
  );
}

function readStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function compareSets(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((value, index) => value === sortedB[index]);
}

export function scorePreviewAnswer(args: {
  itemTypeKey: string;
  answerKey: Record<string, unknown>;
  answerJson: Record<string, unknown> | null;
  options: ItemOptionWire[];
}): PreviewScoreResult {
  const { itemTypeKey, answerKey, answerJson, options } = args;

  if (isManualGradingType(itemTypeKey) && shortAnswerKeywordRule(answerKey) === null) {
    const rubric =
      typeof answerKey["rubric"] === "string" && answerKey["rubric"].trim().length > 0
        ? answerKey["rubric"]
        : null;
    return {
      kind: "manual",
      title: "Marked by an instructor",
      detail: rubric
        ? `An instructor marks learners' answers against this rubric: ${rubric}`
        : "An instructor marks learners' answers to this question.",
    };
  }

  if (!supportsAutoCheck(itemTypeKey) && itemTypeKey !== "short_answer") {
    return {
      kind: "neutral",
      title: "Preview only",
      detail: "This type of question can't be checked automatically yet.",
    };
  }

  if (!answerJson) {
    return {
      kind: "incorrect",
      title: "No answer yet",
      detail: "Answer the question first, then check it.",
    };
  }

  switch (itemTypeKey) {
    case "mcq_single": {
      const selected = answerJson["selectedOptionId"];
      const correct =
        typeof selected === "string" &&
        (selected === answerKey["correctOptionId"] ||
          options.find((option) => option.id === selected)?.isCorrect === true);
      return correct
        ? { kind: "correct", title: "Correct", detail: "That's the right option." }
        : { kind: "incorrect", title: "Incorrect", detail: "That's not the right option." };
    }
    case "mcq_multi": {
      const selected = Array.isArray(answerJson["selectedOptionIds"])
        ? answerJson["selectedOptionIds"].filter(
            (value): value is string => typeof value === "string",
          )
        : [];
      const correctIds =
        Array.isArray(answerKey["correctOptionIds"]) && answerKey["correctOptionIds"].length > 0
          ? answerKey["correctOptionIds"].filter(
              (value): value is string => typeof value === "string",
            )
          : options.filter((option) => option.isCorrect).map((option) => option.id);
      const correct = compareSets(selected, correctIds);
      return correct
        ? {
            kind: "correct",
            title: "Correct",
            detail: "You picked every right option and nothing else.",
          }
        : {
            kind: "incorrect",
            title: "Incorrect",
            detail: "Not quite: check which options are right.",
          };
    }
    case "true_false": {
      const isCorrect = answerJson["value"] === answerKey["value"];
      return isCorrect
        ? { kind: "correct", title: "Correct", detail: "That's right." }
        : {
            kind: "incorrect",
            title: "Incorrect",
            detail: `That's not right. The answer is ${answerKey["value"] === false ? "False" : "True"}.`,
          };
    }
    case "fill_blank": {
      const { right, total } = markFillBlank(answerKey, answerJson);
      if (total > 1) {
        return right === total
          ? { kind: "correct", title: "Correct", detail: "Every blank has an accepted answer." }
          : {
              kind: "incorrect",
              title: right > 0 ? "Partly right" : "Incorrect",
              detail: `Blanks right: ${String(right)} of ${String(total)}. Each right blank earns an equal share of the marks.`,
            };
      }
      return right === 1
        ? { kind: "correct", title: "Correct", detail: "That's an accepted answer." }
        : {
            kind: "incorrect",
            title: "Incorrect",
            detail: "That isn't one of the accepted answers.",
          };
    }
    case "short_answer": {
      const rule = shortAnswerKeywordRule(answerKey);
      if (!rule) {
        return {
          kind: "manual",
          title: "Marked by an instructor",
          detail: "An instructor marks learners' answers to this question.",
        };
      }
      const found = matchedKeywords(answerJson["value"], rule.keywords);
      return found.length >= rule.required
        ? {
            kind: "correct",
            title: "Correct",
            detail: `It mentions ${found.join(", ")}: enough keywords for full marks.`,
          }
        : {
            kind: "incorrect",
            title: "Incorrect",
            detail: `It needs ${String(rule.required)} of the keywords and mentions ${String(found.length)}${found.length > 0 ? ` (${found.join(", ")})` : ""}.`,
          };
    }
    case "matching": {
      // Pair by pair, in any order, as the server grades it.
      const given = readStringRecord(answerJson["pairs"]);
      const expected = readStringRecord(answerKey["pairs"]);
      const keys = Object.keys(expected);
      const isCorrect =
        keys.length > 0 &&
        Object.keys(given).length === keys.length &&
        keys.every((left) => given[left] === expected[left]);
      return isCorrect
        ? { kind: "correct", title: "Correct", detail: "Every pair is matched correctly." }
        : { kind: "incorrect", title: "Incorrect", detail: "Some pairs aren't matched correctly." };
    }
    case "ordering": {
      const isCorrect =
        JSON.stringify(answerJson["order"] ?? null) ===
          JSON.stringify(answerKey["order"] ?? null) &&
        answerJson["order"] != null &&
        answerKey["order"] != null;
      return isCorrect
        ? { kind: "correct", title: "Correct", detail: "The steps are in the right order." }
        : {
            kind: "incorrect",
            title: "Incorrect",
            detail: "The steps aren't in the right order yet.",
          };
    }
    case "swipe": {
      const action = answerJson["action"];
      if (action !== "known" && action !== "unknown") {
        return {
          kind: "incorrect",
          title: "No swipe yet",
          detail: "Swipe the card right (True) or left (False) before checking.",
        };
      }
      const expectedDirection = answerKey["direction"] === "left" ? "left" : "right";
      const responseDirection = action === "known" ? "right" : "left";
      const isCorrect = responseDirection === expectedDirection;
      return isCorrect
        ? {
            kind: "correct",
            title: "Correct",
            detail: `That's right: this statement is ${action === "known" ? "true" : "false"}.`,
          }
        : {
            kind: "incorrect",
            title: "Incorrect",
            detail: `This statement is ${expectedDirection === "right" ? "true (swipe right)" : "false (swipe left)"}.`,
          };
    }
    case "flashcard": {
      // Learners rate themselves: there is nothing to mark wrong.
      const back = typeof answerKey["back"] === "string" ? answerKey["back"] : "";
      const action = answerJson["action"];
      if (action !== "known" && action !== "unknown") {
        return {
          kind: "neutral",
          title: "Flip the card",
          detail: "Flip the card, then say whether you knew it.",
        };
      }
      return {
        kind: action === "known" ? "correct" : "neutral",
        title: action === "known" ? "Knew it" : "Still learning",
        detail: back ? `Back: ${back}` : "This card has no back yet.",
      };
    }
    default:
      return {
        kind: "neutral",
        title: "Preview only",
        detail: "Automatic check is not available for this item type.",
      };
  }
}

export type ItemTypeSchemaJson = {
  fields: string[];
  answerKeyShape: string;
  responseShape: string;
  requiresOptions: boolean;
  gradingMode: "auto" | "manual";
};

export function schemaJsonForItemType(itemTypeKey: string): ItemTypeSchemaJson {
  switch (itemTypeKey) {
    case "mcq_single":
      return {
        fields: ["stem"],
        answerKeyShape: "{ correctOptionId: string }",
        responseShape: "{ selectedOptionId: string }",
        requiresOptions: true,
        gradingMode: "auto",
      };
    case "mcq_multi":
      return {
        fields: ["stem"],
        answerKeyShape: "{ correctOptionIds: string[] }",
        responseShape: "{ selectedOptionIds: string[] }",
        requiresOptions: true,
        gradingMode: "auto",
      };
    case "true_false":
      return {
        fields: ["stem"],
        answerKeyShape: "{ value: boolean }",
        responseShape: "{ value: boolean }",
        requiresOptions: false,
        gradingMode: "auto",
      };
    case "fill_blank":
      return {
        fields: ["stem"],
        answerKeyShape: "{ acceptedValues: string[] } | { blanks: { acceptedValues: string[] }[] }",
        responseShape: "{ value: string } | { values: string[] }",
        requiresOptions: false,
        gradingMode: "auto",
      };
    case "short_answer":
      return {
        fields: ["stem"],
        answerKeyShape:
          "{ rubric?: string, modelAnswer?: string, keywords?: string[], keywordsRequired?: number }",
        responseShape: "{ value: string }",
        requiresOptions: false,
        gradingMode: "manual",
      };
    case "long_answer":
      return {
        fields: ["stem"],
        answerKeyShape: "{ rubric?: string, modelAnswer?: string, maxWords?: number }",
        responseShape: "{ value: string }",
        requiresOptions: false,
        gradingMode: "manual",
      };
    case "matching":
      return {
        fields: ["stem"],
        answerKeyShape: "{ pairs: Record<string, string> }",
        responseShape: "{ pairs: Record<string, string> }",
        requiresOptions: false,
        gradingMode: "auto",
      };
    case "ordering":
      return {
        fields: ["stem"],
        answerKeyShape: "{ order: string[] }",
        responseShape: "{ order: string[] }",
        requiresOptions: false,
        gradingMode: "auto",
      };
    case "file_upload":
      return {
        fields: ["stem"],
        answerKeyShape: "{ rubric?: string, acceptedFileTypes?: string[], maxFileSizeMb?: number }",
        responseShape: "{ assetReferenceId: string, fileName: string, sizeBytes: number }",
        requiresOptions: false,
        gradingMode: "manual",
      };
    case "swipe":
      return {
        fields: ["stem"],
        answerKeyShape: '{ direction: "left" | "right" }',
        responseShape: '{ action: "known" | "unknown" }',
        requiresOptions: false,
        gradingMode: "auto",
      };
    case "flashcard":
      return {
        fields: ["stem"],
        answerKeyShape: "{ back: string }",
        responseShape: '{ action: "known" | "unknown" }',
        requiresOptions: false,
        gradingMode: "auto",
      };
    default:
      return {
        fields: ["stem"],
        answerKeyShape: "object",
        responseShape: "object",
        requiresOptions: false,
        gradingMode: "manual",
      };
  }
}
