/**
 * Lesson content_json metadata type definitions and helpers
 *
 * The content_json field stores structured metadata that extends the core lesson model.
 * These helpers ensure safe parsing and merging without wiping unrelated keys.
 */

export type LessonContentMetadata = {
  body?: string | null;
  features?: {
    allowComments?: boolean;
    enableDownloads?: boolean;
    showTranscript?: boolean;
  };
  displayInSyllabus?: boolean;
  thumbnailAssetReferenceId?: string | null;
  primaryAssetReferenceId?: string | null;
  primaryAssetFileName?: string | null;
  transcriptText?: string | null;
  transcriptAssetReferenceId?: string | null;
  live?: {
    meetingUrl?: string | null;
    scheduledAt?: string | null;
    provider?: "custom" | "zoom" | "teams" | null;
    instructions?: string | null;
  };
  assessmentId?: string | null;
  discussionPostId?: string | null;
  videoProvider?: string | null;
  videoUrl?: string | null;
  [key: string]: unknown;
};

/**
 * Parse content_json from database into typed object
 */
export function parseContentMetadata(contentJson: unknown): LessonContentMetadata {
  if (!contentJson || typeof contentJson !== "object" || Array.isArray(contentJson)) {
    return {};
  }
  return contentJson as LessonContentMetadata;
}

/**
 * Merge partial updates into existing content_json without wiping unrelated keys
 */
export function mergeContentMetadata(
  existing: unknown,
  updates: Partial<LessonContentMetadata>,
): LessonContentMetadata {
  const existingContent = parseContentMetadata(existing);
  return {
    ...existingContent,
    ...updates,
  };
}

/**
 * Get default feature flags (all enabled by default for backward compatibility)
 */
export function getDefaultFeatures(): Required<NonNullable<LessonContentMetadata["features"]>> {
  return {
    allowComments: true,
    enableDownloads: true,
    showTranscript: true,
  };
}

/**
 * A lesson's features with defaults applied. Comments need both switches on:
 * the course's and the lesson's.
 */
export function getEffectiveFeatures(lesson: {
  contentJson: unknown;
  courseCommentsEnabled: boolean;
}): Required<NonNullable<LessonContentMetadata["features"]>> {
  const defaults = getDefaultFeatures();
  const features = parseContentMetadata(lesson.contentJson).features ?? {};
  return {
    allowComments:
      lesson.courseCommentsEnabled && (features.allowComments ?? defaults.allowComments),
    enableDownloads: features.enableDownloads ?? defaults.enableDownloads,
    showTranscript: features.showTranscript ?? defaults.showTranscript,
  };
}

/**
 * Check if lesson should be displayed in syllabus (default true)
 */
export function shouldDisplayInSyllabus(content: LessonContentMetadata): boolean {
  return content.displayInSyllabus ?? true;
}
