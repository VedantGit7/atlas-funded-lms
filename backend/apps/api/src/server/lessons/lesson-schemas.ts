import { z } from "zod";
import { isHttpUrl } from "@atlas/core/text/safe-text";
import { mutationBodySchema } from "@atlas/membership/schemas/shared";
import { publishStatusStudioSchema } from "../courses/course-authoring-schemas";
import { tagSummarySchema } from "../tags/tag-schemas";
import { LESSON_TITLE_MAX_LENGTH } from "./lesson-title.contract";
import { LIVE_CLASS_PROVIDERS } from "./live-class.contract";

export const videoProviderSchema = z.enum(["youtube", "vimeo", "bunny"]);

const forbiddenIdentityFields = {
  userId: z.never().optional(),
  memberId: z.never().optional(),
  membershipId: z.never().optional(),
  enrollmentId: z.never().optional(),
  createdBy: z.never().optional(),
  courseId: z.never().optional(),
  moduleId: z.never().optional(),
  status: z.never().optional(),
};

const updateLessonForbiddenFields = {
  userId: z.never().optional(),
  memberId: z.never().optional(),
  membershipId: z.never().optional(),
  enrollmentId: z.never().optional(),
  createdBy: z.never().optional(),
  courseId: z.never().optional(),
  status: z.never().optional(),
};

const safeUrlSchema = z.url().refine(isHttpUrl, { message: "Video links must use http or https." });

const lessonContentSchema = z
  .union([z.string().trim().max(500_000), z.record(z.string(), z.unknown())])
  .optional();

function rejectUnsafeHtml(value: string): boolean {
  return !/<script[\s>]/i.test(value);
}

export const lessonDetailQuerySchema = z
  .object({
    view: z.literal("studio").optional(),
    tagId: z.uuid().optional(),
  })
  .strict();

export type LessonDetailQuery = z.output<typeof lessonDetailQuerySchema>;

export const studioLessonTypeCreateSchema = z.enum([
  "video",
  "audio",
  "pdf",
  "slides",
  "live",
  "article",
  "scorm",
  "section_quiz",
  "assignment",
]);

export type StudioLessonTypeCreate = z.output<typeof studioLessonTypeCreateSchema>;

export const studioLessonTypeSchema = z.enum([
  ...studioLessonTypeCreateSchema.options,
  "text",
  "mixed",
]);

export type StudioLessonType = z.output<typeof studioLessonTypeSchema>;

export const createLessonBodySchema = mutationBodySchema({
  title: z.string().trim().min(1).max(LESSON_TITLE_MAX_LENGTH),
  description: z.string().trim().max(5000).optional(),
  lessonType: studioLessonTypeCreateSchema.optional(),
  content: lessonContentSchema,
  videoProvider: videoProviderSchema.optional(),
  videoUrl: safeUrlSchema.optional(),
  durationSeconds: z.coerce.number().int().min(0).max(86400).optional(),
  position: z.coerce.number().int().min(1).max(500).optional(),
  isPreview: z.boolean().optional(),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase alphanumeric with hyphens.")
    .optional(),
  ...forbiddenIdentityFields,
});

export type CreateLessonBody = z.output<typeof createLessonBodySchema>;

export const updateLessonBodySchema = mutationBodySchema({
  title: z.string().trim().min(1).max(LESSON_TITLE_MAX_LENGTH).optional(),
  description: z.string().trim().max(5000).optional(),
  lessonType: studioLessonTypeSchema.optional(),
  content: lessonContentSchema,
  videoProvider: videoProviderSchema.optional(),
  videoUrl: safeUrlSchema.optional(),
  durationSeconds: z.coerce.number().int().min(0).max(86400).optional(),
  position: z.coerce.number().int().min(1).max(500).optional(),
  moduleId: z.uuid().optional(),
  isPreview: z.boolean().optional(),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase alphanumeric with hyphens.")
    .optional(),
  ...updateLessonForbiddenFields,
}).superRefine((value, ctx) => {
  if (typeof value.content === "string" && !rejectUnsafeHtml(value.content)) {
    ctx.addIssue({
      code: "custom",
      message: "Content contains unsafe HTML.",
      path: ["content"],
    });
  }
});

export type UpdateLessonBody = z.output<typeof updateLessonBodySchema>;

export const learnerLessonOutlineItemSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  position: z.number().int(),
  durationSeconds: z.number().int().nullable().optional(),
  tags: z.array(tagSummarySchema).optional(),
});

export const studioLessonOutlineItemSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  position: z.number().int(),
  status: publishStatusStudioSchema,
  lessonType: studioLessonTypeSchema.nullable().optional(),
  videoUrl: z.string().nullable().optional(),
  durationSeconds: z.number().int().nullable().optional(),
  tags: z.array(tagSummarySchema).optional(),
});

export const learnerLessonsResponseSchema = z.object({
  data: z.object({
    items: z.array(learnerLessonOutlineItemSchema),
  }),
});

export const studioLessonsResponseSchema = z.object({
  data: z.object({
    items: z.array(studioLessonOutlineItemSchema),
  }),
});

export const studioLessonResponseSchema = z.object({
  data: studioLessonOutlineItemSchema,
});

/**
 * Watching a video, audio or live-class recording, or joining the class
 * (lesson-completion-rule.ts). Absent or null: the lesson keeps "Mark complete".
 */
export const lessonMediaProgressSchema = z.object({
  rule: z.enum(["watch", "live"]),
  /** The share to play, in percent: the course's setting. */
  requiredPct: z.number().int().min(50).max(100),
  watchedPct: z.number().int().min(0).max(100),
  /** The length the player reported; null until it has. */
  durationSeconds: z.number().min(0).nullable(),
  /** The seconds played, as merged [start, end) ranges. */
  watched: z.array(z.tuple([z.number().min(0), z.number().min(0)])).max(200),
  joinedLiveAt: z.iso.datetime().nullable(),
});

export const lessonProgressStateSchema = z.object({
  status: z.enum(["not_started", "in_progress", "completed"]),
  progressPct: z.number().int().min(0).max(100),
  positionSeconds: z.number().int().min(0).nullable(),
  completedAt: z.iso.datetime().nullable(),
  lastSeenAt: z.iso.datetime().nullable(),
  media: lessonMediaProgressSchema.nullable().optional(),
});

/** A lesson's main file, signed for a short time so the player can show it. */
export const lessonPlayerFileSchema = z.object({
  name: z.string(),
  url: z.string(),
  contentType: z.string().nullable(),
  expiresAt: z.string().nullable(),
});
export type LessonPlayerFile = z.infer<typeof lessonPlayerFileSchema>;

/**
 * A quiz lesson's card before the quiz starts: the rules, and where the
 * learner stands (see quiz-summary.ts). In the Studio preview the learner
 * fields describe nobody: no attempts, not passed.
 */
export const lessonQuizSummarySchema = z.object({
  title: z.string(),
  /** False while the quiz is not published: learners can't start it yet. */
  available: z.boolean(),
  questionCount: z.number().int(),
  passMarkPercent: z.number(),
  timeLimitSeconds: z.number().int().nullable(),
  attemptsAllowed: z.number().int(),
  attemptsUsed: z.number().int(),
  attemptsRemaining: z.number().int(),
  /**
   * When the learner may start their next attempt (ISO), if the quiz asks
   * them to wait after the last one; null or absent when they may start now.
   */
  nextAttemptAt: z.string().nullable().optional(),
  /** 0 when not proctored; otherwise the level the learner must agree to. */
  proctoringLevel: z.number().int().min(0).max(3),
  inProgressAttemptId: z.string().nullable(),
  bestScorePercent: z.number().nullable(),
  passed: z.boolean(),
  lastAttempt: z
    .object({
      id: z.string(),
      status: z.enum(["SUBMITTED", "GRADED"]),
      scorePercent: z.number().nullable(),
      passed: z.boolean().nullable(),
    })
    .nullable(),
});
export type LessonQuizSummary = z.infer<typeof lessonQuizSummarySchema>;

/**
 * What a lesson shows, by kind (see lesson-player-content.ts). Every kind may
 * carry `body`: article text, or notes shown with a video, file or quiz.
 * Internal fields of content_json (discussion thread, storage references,
 * settings) never appear here.
 */
export const lessonPlayerContentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("article"), body: z.string().nullable() }),
  z.object({ kind: z.literal("video"), body: z.string().nullable() }),
  z.object({
    kind: z.literal("quiz"),
    assessmentId: z.string().nullable(),
    body: z.string().nullable(),
    quiz: lessonQuizSummarySchema.nullable().optional(),
  }),
  z.object({
    kind: z.literal("live"),
    /** A live class (S3.6); see live-class.contract.ts. */
    live: z
      .object({
        provider: z.enum(LIVE_CLASS_PROVIDERS).nullable(),
        meetingUrl: z.string().nullable(),
        /** The start as an exact moment (ISO); null for an old class saved without a time. */
        startsAt: z.string().nullable(),
        endsAt: z.string().nullable(),
        /** The class's own time zone (IANA), named next to the learner's time when they differ. */
        timeZone: z.string(),
        durationMinutes: z.number().int(),
        /** Shown once the class has ended. */
        recordingUrl: z.string().nullable(),
        instructions: z.string().nullable(),
      })
      .nullable(),
    body: z.string().nullable(),
  }),
  z.object({
    kind: z.literal("file"),
    fileType: z.enum(["audio", "pdf", "slides", "scorm"]),
    file: lessonPlayerFileSchema.nullable(),
    body: z.string().nullable(),
  }),
  z.object({
    kind: z.literal("assignment"),
    /** Instructions. */
    body: z.string().nullable(),
    /** Where the work is handed in; null until the instructor sets it up (S1.12). */
    assessmentId: z.string().nullable(),
    /** When the work is due (ISO), or null. */
    dueAt: z.string().nullable(),
    /** What the marks are out of. */
    maxMarks: z.number().nullable().optional(),
    /** The learner's submission so far, as for a quiz. */
    quiz: lessonQuizSummarySchema.nullable().optional(),
  }),
]);
export type LessonPlayerContent = z.infer<typeof lessonPlayerContentSchema>;

/** The lesson's on/off switches set in Studio (comments, downloads, transcript). */
export const lessonFeaturesSchema = z.object({
  allowComments: z.boolean().optional(),
  enableDownloads: z.boolean().optional(),
  showTranscript: z.boolean().optional(),
});

export const learnerLessonDetailSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid(),
  moduleId: z.uuid(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  lessonType: z.string().nullable().optional(),
  content: lessonPlayerContentSchema.nullable().optional(),
  videoProvider: videoProviderSchema.nullable().optional(),
  videoUrl: z.url().nullable().optional(),
  durationSeconds: z.number().int().nullable().optional(),
  position: z.number().int(),
  progress: lessonProgressStateSchema.nullable().optional(),
  // Declared so they reach the learner: an undeclared key is dropped when the
  // route validates its output, so these switches were never applied.
  features: lessonFeaturesSchema.optional(),
  thumbnailUrl: z.string().nullable().optional(),
  transcriptText: z.string().nullable().optional(),
  navigation: z.object({
    previousLessonId: z.uuid().nullable(),
    nextLessonId: z.uuid().nullable(),
  }),
  tags: z.array(tagSummarySchema).optional(),
});

export const studioLessonDetailSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid(),
  moduleId: z.uuid(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  lessonType: z.string().nullable().optional(),
  content: z.unknown().nullable().optional(),
  videoProvider: videoProviderSchema.nullable().optional(),
  videoUrl: z.url().nullable().optional(),
  durationSeconds: z.number().int().nullable().optional(),
  position: z.number().int(),
  status: publishStatusStudioSchema,
  /** The section's and course's status: what editing and publishing this lesson does depends on them. */
  moduleStatus: publishStatusStudioSchema,
  courseStatus: publishStatusStudioSchema,
  isPreview: z.boolean().optional(),
  tags: z.array(tagSummarySchema).optional(),
  /** Exactly what a learner will see, for the Studio preview. */
  playerContent: lessonPlayerContentSchema.optional(),
});

export const learnerLessonDetailResponseSchema = z.object({
  data: learnerLessonDetailSchema,
});

export const studioLessonDetailResponseSchema = z.object({
  data: studioLessonDetailSchema,
});

export const deleteLessonResponseSchema = z.object({
  data: z.object({
    id: z.uuid(),
    deleted: z.literal(true),
  }),
});

export const createLessonAssetBodySchema = mutationBodySchema({
  assetType: z.string().trim().min(1).max(80),
  provider: z.string().trim().min(1).max(80),
  storageReferenceId: z.uuid().optional(),
  objectKeyOrUrl: z.string().trim().min(1).max(2000).optional(),
  displayOrder: z.coerce.number().int().min(0).max(500).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  ...forbiddenIdentityFields,
});

export type CreateLessonAssetBody = z.output<typeof createLessonAssetBodySchema>;

export const deleteLessonAssetQuerySchema = z
  .object({
    assetId: z.uuid(),
    tenant_id: z.never().optional(),
    tenantId: z.never().optional(),
  })
  .strict();

export type DeleteLessonAssetQuery = z.output<typeof deleteLessonAssetQuerySchema>;

export const lessonAssetItemSchema = z.object({
  id: z.uuid(),
  assetType: z.string(),
  provider: z.string(),
  fileName: z.string().nullable().optional(),
  contentType: z.string().nullable().optional(),
  displayOrder: z.number().int().nullable().optional(),
  downloadUrl: z.url().nullable().optional(),
  downloadExpiresAt: z.iso.datetime().nullable().optional(),
  externalUrl: z.url().nullable().optional(),
});

export const lessonAssetsResponseSchema = z.object({
  data: z.object({
    items: z.array(lessonAssetItemSchema),
  }),
});

export const deleteLessonAssetResponseSchema = z.object({
  data: z.object({
    id: z.uuid(),
    deleted: z.literal(true),
  }),
});

export const lessonAssetUploadBodySchema = mutationBodySchema({
  purpose: z.enum(["lesson.asset", "lesson.attachment", "lesson.thumbnail"]),
  fileName: z.string().min(1).max(240),
  contentType: z.string().min(1).max(180),
  sizeBytes: z.number().int().min(1),
  checksumSha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable()
    .optional(),
  ...forbiddenIdentityFields,
}).strict();

export type LessonAssetUploadBody = z.output<typeof lessonAssetUploadBodySchema>;

export const lessonAssetBlobBodySchema = mutationBodySchema({
  assetReferenceId: z.uuid(),
  contentBase64: z.string().min(1),
  ...forbiddenIdentityFields,
}).strict();

export type LessonAssetBlobBody = {
  assetReferenceId: string;
  contentBase64?: string;
  contentBuffer?: Buffer;
};

export const lessonAssetConfirmBodySchema = mutationBodySchema({
  assetReferenceId: z.uuid(),
  ...forbiddenIdentityFields,
}).strict();

export type LessonAssetConfirmBody = z.output<typeof lessonAssetConfirmBodySchema>;

export const lessonAssetBlobResponseSchema = z.object({
  data: z.object({
    assetReferenceId: z.uuid(),
    stored: z.literal(true),
  }),
});

export const lessonProgressBodySchema = mutationBodySchema({
  positionSeconds: z.coerce.number().int().min(0).max(86400).optional(),
  completed: z.boolean().optional(),
  /** Seconds the player played since the last save, as [start, end) ranges. */
  watched: z
    .array(z.tuple([z.number().min(0).max(86400), z.number().min(0).max(86400)]))
    .max(50)
    .optional(),
  /** The media's length, as the player reports it. */
  mediaDurationSeconds: z.number().min(1).max(86400).optional(),
  /** The learner opened the live class's join link from the lesson. */
  joinedLive: z.literal(true).optional(),
  ...forbiddenIdentityFields,
});

export type LessonProgressBody = z.output<typeof lessonProgressBodySchema>;

export const lessonProgressResponseSchema = z.object({
  data: lessonProgressStateSchema,
});
