import { describe, expect, it } from "vitest";
import {
  videoEmbedSrc,
  vimeoVideoId,
  youtubeVideoId,
} from "../../../frontend/apps/web/src/features/lessons/video-links";
import {
  canEmbedLessonVideo,
  inferVideoProviderFromUrl,
} from "../../../frontend/apps/web/src/features/lessons/lesson-video-embed";
import {
  ADDABLE_LESSON_TYPE_OPTIONS,
  LESSON_TYPE_OPTIONS,
} from "../../../frontend/apps/web/src/features/studio/courses/lesson-type-options";

// S1.11: a video lesson is a pasted YouTube link (D6), and SCORM isn't offered (D10).
describe("YouTube links an author pastes (S1.11)", () => {
  const id = "dQw4w9WgXcQ";

  it.each([
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=42s`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}`,
    `https://youtu.be/${id}?si=share-tracking`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}?feature=share`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    `  https://youtu.be/${id}  `,
  ])("finds the video in %s", (url) => {
    expect(youtubeVideoId(url)).toBe(id);
    expect(inferVideoProviderFromUrl(url)).toBe("youtube");
    expect(canEmbedLessonVideo("youtube", url)).toBe(true);
    expect(videoEmbedSrc(url)).toEqual({
      provider: "youtube",
      src: `https://www.youtube.com/embed/${id}?rel=0`,
    });
  });

  it.each([
    "https://www.youtube.com/",
    "https://www.youtube.com/@somechannel",
    "https://www.youtube.com/playlist?list=PL1234567890",
    "https://www.youtube.com/watch?v=<script>",
    "https://evil.example/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)",
    "not a link",
  ])("refuses %s", (url) => {
    expect(youtubeVideoId(url)).toBeNull();
    expect(canEmbedLessonVideo("youtube", url)).toBe(false);
    expect(videoEmbedSrc(url)).toBeNull();
  });

  it("plays Vimeo links on Vimeo's player", () => {
    expect(vimeoVideoId("https://vimeo.com/76979871")).toBe("76979871");
    expect(videoEmbedSrc("https://player.vimeo.com/video/76979871")).toEqual({
      provider: "vimeo",
      src: "https://player.vimeo.com/video/76979871",
    });
    expect(canEmbedLessonVideo("vimeo", "https://vimeo.com/channels/staffpicks")).toBe(false);
  });
});

describe("lesson types offered when adding a lesson (D10)", () => {
  it("leaves SCORM out of the picker but keeps its label for old lessons", () => {
    expect(ADDABLE_LESSON_TYPE_OPTIONS.map((option) => option.id)).not.toContain("scorm");
    expect(LESSON_TYPE_OPTIONS.map((option) => option.id)).toContain("scorm");
    expect(ADDABLE_LESSON_TYPE_OPTIONS.map((option) => option.id)).toContain("video");
  });
});
