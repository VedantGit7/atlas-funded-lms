import { z } from "zod";

/**
 * The results wall (competitor plan #17): a learner shares a result with a
 * private proof screenshot, staff approve it, and it shows on the public
 * results page under the name the learner chose.
 */

export const resultKindSchema = z.enum([
  "challenge_passed",
  "funded",
  "payout",
  "milestone",
  "other",
]);
export const nameDisplaySchema = z.enum(["full", "first_name", "initials", "anonymous"]);
export const resultStatusSchema = z.enum(["PENDING", "APPROVED", "DECLINED", "WITHDRAWN"]);

export const RESULT_KIND_LABELS: Record<z.infer<typeof resultKindSchema>, string> = {
  challenge_passed: "Passed a challenge",
  funded: "Got funded",
  payout: "First payout",
  milestone: "Milestone",
  other: "Result",
};

export const proofUploadBodySchema = z
  .object({
    fileName: z.string().min(1).max(240),
    contentType: z.string().min(1).max(180),
    sizeBytes: z.number().int().min(1),
  })
  .strict();

export const createResultBodySchema = z
  .object({
    kind: resultKindSchema,
    headline: z.string().trim().min(3).max(120),
    story: z.string().trim().max(1000).nullable().optional(),
    achievedOn: z.iso.date().nullable().optional(),
    proofAssetReferenceId: z.uuid().nullable().optional(),
    nameDisplay: nameDisplaySchema.default("first_name"),
  })
  .strict();

export const updateMyResultBodySchema = z.object({ nameDisplay: nameDisplaySchema }).strict();

export const myResultSchema = z.object({
  id: z.uuid(),
  kind: resultKindSchema,
  headline: z.string(),
  story: z.string().nullable(),
  achievedOn: z.iso.date().nullable(),
  hasProof: z.boolean(),
  nameDisplay: nameDisplaySchema,
  /** The name as the public wall shows it. */
  shownAs: z.string(),
  status: resultStatusSchema,
  reviewNote: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const myResultsResponseSchema = z.object({
  data: z.object({ items: z.array(myResultSchema) }),
});
export const myResultResponseSchema = z.object({ data: myResultSchema });

export const staffResultSchema = myResultSchema.extend({
  membershipId: z.uuid(),
  learnerName: z.string(),
  learnerEmail: z.string().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
});

export const staffResultsQuerySchema = z
  .object({ status: z.enum(["PENDING", "APPROVED", "DECLINED", "ALL"]).default("PENDING") })
  .strict();

export const staffResultsResponseSchema = z.object({
  data: z.object({ items: z.array(staffResultSchema) }),
});

export const decideResultBodySchema = z
  .object({
    decision: z.enum(["approve", "decline", "unpublish"]),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const staffResultResponseSchema = z.object({ data: staffResultSchema });

export const proofLinkResponseSchema = z.object({
  data: z.object({ url: z.string(), expiresAt: z.iso.datetime() }),
});

export const publicResultSchema = z.object({
  id: z.uuid(),
  kind: resultKindSchema,
  kindLabel: z.string(),
  headline: z.string(),
  story: z.string().nullable(),
  achievedOn: z.iso.date().nullable(),
  shownAs: z.string(),
  approvedAt: z.iso.datetime(),
});

export const publicResultsResponseSchema = z.object({
  data: z.object({
    items: z.array(publicResultSchema),
    counts: z.record(z.string(), z.number().int().nonnegative()),
  }),
});

export type MyResult = z.infer<typeof myResultSchema>;
export type MyResultsResponse = z.infer<typeof myResultsResponseSchema>;
export type StaffResult = z.infer<typeof staffResultSchema>;
export type PublicResult = z.infer<typeof publicResultSchema>;
export type PublicResultsResponse = z.infer<typeof publicResultsResponseSchema>;
export type NameDisplay = z.infer<typeof nameDisplaySchema>;
export type ResultKind = z.infer<typeof resultKindSchema>;
