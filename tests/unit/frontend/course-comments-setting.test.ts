import { describe, expect, it } from "vitest";
import {
  courseCommentsEnabled,
  mergeCourseCommentsIntoTags,
} from "../../../frontend/apps/web/src/features/studio/courses/course-comments-settings";
import {
  lessonSettingsFromDetail,
  buildLessonSettingsPayload,
} from "../../../frontend/apps/web/src/features/studio/courses/inline-lesson-editor/lesson-settings-metadata";

describe("comments settings in Studio", () => {
  it("shows comments as on until they are turned off, whatever the old screen saved", () => {
    const old = { studioFeatures: { discussionsBookmarks: { discussions: false } } };
    expect(courseCommentsEnabled({})).toBe(true);
    expect(courseCommentsEnabled({ tags: old })).toBe(true);
    const off = mergeCourseCommentsIntoTags({ ...old, level: "x" }, false);
    expect(courseCommentsEnabled({ tags: off })).toBe(false);
    expect(off).toMatchObject({ ...old, level: "x" });
  });

  it("keeps an untouched lesson's comments, downloads and transcript on when its settings are saved", () => {
    type Lesson = Parameters<typeof lessonSettingsFromDetail>[0];
    const lesson = (content: Record<string, unknown>) =>
      ({ title: "Lesson", description: null, isPreview: false, content }) as unknown as Lesson;
    const saved = (content: Record<string, unknown>) =>
      buildLessonSettingsPayload(lesson(content), lessonSettingsFromDetail(lesson(content)))
        .content["features"];
    const on = { allowComments: true, enableDownloads: true, showTranscript: true };
    expect(saved({})).toEqual(on);
    expect(saved({ features: { allowComments: false } })).toEqual({ ...on, allowComments: false });
  });
});
