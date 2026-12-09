import type { StudioLessonTypeCreate } from "@atlas/contracts/lessons/lesson-schemas";
import { LESSON_TYPE_OPTIONS } from "../lesson-type-options";

export type InlineLessonEditorType = Extract<
  StudioLessonTypeCreate,
  "video" | "audio" | "pdf" | "slides" | "live" | "article" | "section_quiz" | "assignment"
>;

export const INLINE_LESSON_EDITOR_TYPES = new Set<InlineLessonEditorType>([
  "video",
  "audio",
  "pdf",
  "slides",
  "live",
  "article",
  "section_quiz",
  "assignment",
]);

export function isInlineLessonEditorType(
  lessonType: string | null | undefined,
): lessonType is InlineLessonEditorType {
  return lessonType != null && INLINE_LESSON_EDITOR_TYPES.has(lessonType as InlineLessonEditorType);
}

export function resolveLessonTypeLabel(lessonType: string | null | undefined): string {
  if (!lessonType) return "Lesson";
  const match = LESSON_TYPE_OPTIONS.find((option) => option.id === lessonType);
  if (match) return match.label;
  if (lessonType === "text") return "Article";
  if (lessonType === "mixed") return "Mixed";
  return lessonType.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function resolveLessonAccentToken(lessonType: string | null | undefined): string {
  const match = LESSON_TYPE_OPTIONS.find((option) => option.id === lessonType);
  return match?.accentToken ?? "--admin-primary";
}

/** Lesson types whose content is one uploaded file (video lessons use a link instead). */
export type InlineLessonFileType = Extract<InlineLessonEditorType, "audio" | "pdf" | "slides">;

export function isInlineLessonFileType(
  lessonType: InlineLessonEditorType | "unsupported",
): lessonType is InlineLessonFileType {
  return lessonType === "audio" || lessonType === "pdf" || lessonType === "slides";
}

type UploadWorkspaceMeta = {
  panelTitle: string;
  accept: string;
  /** The files that fit, as the drop zone says it. */
  formats: string;
};

export function uploadWorkspaceMeta(lessonType: InlineLessonFileType): UploadWorkspaceMeta {
  if (lessonType === "audio") {
    return {
      panelTitle: "Audio file",
      accept: "audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac",
      formats: "MP3, M4A, WAV, OGG, AAC or FLAC",
    };
  }
  if (lessonType === "pdf") {
    return {
      panelTitle: "PDF file",
      accept: "application/pdf,.pdf",
      formats: "PDF",
    };
  }
  return {
    panelTitle: "Slides file",
    accept:
      ".ppt,.pptx,.pdf,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation",
    formats: "PowerPoint (.ppt or .pptx) or PDF. A PDF opens in the lesson; PowerPoint downloads.",
  };
}

export function normalizeLessonTypeForEditor(
  lessonType: string | null | undefined,
): InlineLessonEditorType | "unsupported" {
  if (lessonType === "text") return "article";
  if (isInlineLessonEditorType(lessonType)) return lessonType;
  return "unsupported";
}
