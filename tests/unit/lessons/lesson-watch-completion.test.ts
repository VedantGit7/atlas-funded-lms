// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "../../../frontend/apps/web/node_modules/react";
import { createRoot, type Root } from "../../../frontend/apps/web/node_modules/react-dom/client";
import {
  DEFAULT_LESSON_COMPLETION_SETTINGS,
  mergeLessonCompletionIntoTags,
  normalizeWatchedRanges,
  readLessonCompletionSettings,
  resumeFromSeconds,
  watchedPercent,
} from "../../../backend/apps/api/src/server/lessons/lesson-watch.contract";
import {
  applyMediaInput,
  evaluateMediaCompletion,
  isTrackableVideoUrl,
  lessonCompletionRule,
  readMediaProgress,
  type LessonCompletionRule,
} from "../../../backend/apps/api/src/server/lessons/lesson-completion-rule";

const { mockPost } = vi.hoisted(() => ({ mockPost: vi.fn() }));

vi.mock("../../../frontend/apps/web/src/lib/client-api", () => ({
  clientApi: { post: mockPost },
  ClientApiError: class ClientApiError extends Error {},
  toast: { success: vi.fn() },
}));

vi.mock("../../../frontend/apps/web/src/observability/capture-product-event", () => ({
  captureProductEvent: vi.fn(),
}));

import {
  LessonProgressProvider,
  type LessonProgressState,
} from "../../../frontend/apps/web/src/features/lessons/lesson-progress-context";
import { MarkCompleteButton } from "../../../frontend/apps/web/src/features/lessons/mark-complete-button";
import { createPlaybackSampler } from "../../../frontend/apps/web/src/features/lessons/tracked-media";

/**
 * Owner, 9 Dec 2026: video, audio and live-class lessons complete by
 * watching (90% unless the course changes it), counted in seconds played.
 */

describe("counting what was watched", () => {
  it("merges, clamps and drops ranges", () => {
    expect(
      normalizeWatchedRanges(
        [
          [30, 60],
          [0, 10],
          [10.5, 20],
          [55, 80],
          [90, 85],
          [-5, 2],
          [95, 400],
        ],
        100,
      ),
    ).toEqual([
      [0, 20],
      [30, 80],
      [95, 100],
    ]);
  });

  it("counts the same stretch once and ignores the length when unknown", () => {
    const ranges: Array<[number, number]> = [
      [0, 45],
      [0, 45],
      [40, 50],
    ];
    expect(watchedPercent(ranges, 100)).toBe(50);
    expect(watchedPercent(ranges, null)).toBe(0);
  });

  it("keeps at most 200 ranges, the longest", () => {
    const many = Array.from({ length: 300 }, (_, i): [number, number] => [
      i * 10,
      i * 10 + (i % 2 === 0 ? 5 : 2),
    ]);
    const kept = normalizeWatchedRanges(many);
    expect(kept).toHaveLength(200);
    expect(kept.every(([start, end]) => end - start >= 2)).toBe(true);
  });

  it("resumes from the saved place, not from the very end", () => {
    expect(resumeFromSeconds(null, 600)).toBe(0);
    expect(resumeFromSeconds(3, 600)).toBe(0);
    expect(resumeFromSeconds(312.7, 600)).toBe(312);
    expect(resumeFromSeconds(595, 600)).toBe(0);
  });
});

describe("the course setting", () => {
  it("is on at 90% until changed, and keeps other settings when saved", () => {
    expect(readLessonCompletionSettings(undefined)).toEqual(DEFAULT_LESSON_COMPLETION_SETTINGS);
    expect(DEFAULT_LESSON_COMPLETION_SETTINGS).toEqual({ autoComplete: true, watchPercent: 90 });

    const tags = mergeLessonCompletionIntoTags(
      { level: "beginner", studioFeatures: { certificate: true } },
      { autoComplete: true, watchPercent: 75 },
    );
    expect(tags).toMatchObject({
      level: "beginner",
      studioFeatures: {
        certificate: true,
        lessonCompletion: { autoComplete: true, watchPercent: 75 },
      },
    });
    expect(readLessonCompletionSettings(tags).watchPercent).toBe(75);
  });

  it("clamps a stored share to 50–100", () => {
    const read = (watchPercent: unknown) =>
      readLessonCompletionSettings({
        studioFeatures: { lessonCompletion: { autoComplete: true, watchPercent } },
      }).watchPercent;
    expect(read(10)).toBe(50);
    expect(read(140)).toBe(100);
    expect(read("80")).toBe(90);
  });
});

describe("which lessons complete by watching", () => {
  const rule = (args: Partial<Parameters<typeof lessonCompletionRule>[0]>) =>
    lessonCompletionRule({
      contentJson: null,
      videoProvider: null,
      videoUrl: null,
      courseTags: null,
      academyTimeZone: "UTC",
      now: Date.parse("2026-12-09T12:00:00Z"),
      ...args,
    });

  it("YouTube, Vimeo and audio do; Bunny, articles and quizzes don't", () => {
    expect(rule({ videoProvider: "youtube", videoUrl: "https://youtu.be/aqz-KE-bpKQ" }).kind).toBe(
      "watch",
    );
    expect(rule({ videoProvider: "vimeo", videoUrl: "https://vimeo.com/76979871" }).kind).toBe(
      "watch",
    );
    expect(rule({ contentJson: { type: "audio" } }).kind).toBe("watch");
    expect(
      rule({ videoProvider: "bunny", videoUrl: "https://video.bunnycdn.com/play/1/abc" }).kind,
    ).toBe("manual");
    expect(rule({ contentJson: { type: "article", body: "Hi" } }).kind).toBe("manual");
    expect(rule({ contentJson: { type: "section_quiz", assessmentId: "x" } }).kind).toBe("manual");
  });

  it("nothing does when the course turns it off", () => {
    expect(
      rule({
        videoProvider: "youtube",
        videoUrl: "https://youtu.be/aqz-KE-bpKQ",
        courseTags: { studioFeatures: { lessonCompletion: { autoComplete: false } } },
      }).kind,
    ).toBe("manual");
  });

  it("a live class does once it has a time", () => {
    const live = (startsAt: string | null) =>
      rule({
        contentJson: {
          type: "live",
          live: {
            startsAt,
            durationMinutes: 60,
            timeZone: "UTC",
            recordingUrl: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
          },
        },
      });
    expect(live(null).kind).toBe("manual");
    expect(live("2026-12-09T11:30:00Z")).toMatchObject({
      kind: "live",
      phase: "live",
      recordingTrackable: true,
    });
    expect(live("2026-12-09T09:00:00Z")).toMatchObject({ kind: "live", phase: "ended" });
  });

  it("recognises followable recording links", () => {
    expect(isTrackableVideoUrl("https://www.youtube.com/watch?v=aqz-KE-bpKQ")).toBe(true);
    expect(isTrackableVideoUrl("https://player.vimeo.com/video/76979871")).toBe(true);
    expect(isTrackableVideoUrl("https://drive.google.com/file/d/abc/view")).toBe(false);
    expect(isTrackableVideoUrl("https://evil.example/youtube.com")).toBe(false);
    expect(isTrackableVideoUrl("javascript:alert(1)")).toBe(false);
  });
});

describe("deciding completion", () => {
  const watch: LessonCompletionRule = { kind: "watch", requiredPct: 90 };
  const now = new Date("2026-12-09T12:00:00Z");

  it("needs the share played once the length is known", () => {
    const empty = readMediaProgress(null);
    expect(evaluateMediaCompletion(watch, empty)).toEqual({
      met: false,
      manualBlocked: false,
      watchedPct: 0,
    });
    const half = applyMediaInput(
      empty,
      { watched: [[0, 50]], mediaDurationSeconds: 100 },
      watch,
      now,
    );
    expect(evaluateMediaCompletion(watch, half.next)).toMatchObject({
      met: false,
      manualBlocked: true,
      watchedPct: 50,
    });
    const most = applyMediaInput(half.next, { watched: [[50, 90]] }, watch, now);
    expect(evaluateMediaCompletion(watch, most.next).met).toBe(true);
  });

  it("records a join only while the class is open or on", () => {
    const liveRule = (phase: "upcoming" | "open" | "live" | "ended"): LessonCompletionRule => ({
      kind: "live",
      requiredPct: 90,
      phase,
      recordingTrackable: false,
    });
    const empty = readMediaProgress(null);
    expect(applyMediaInput(empty, { joinedLive: true }, liveRule("upcoming"), now).changed).toBe(
      false,
    );
    expect(applyMediaInput(empty, { joinedLive: true }, liveRule("ended"), now).changed).toBe(
      false,
    );
    const joined = applyMediaInput(empty, { joinedLive: true }, liveRule("live"), now).next;
    expect(joined.joinedLiveAt).toBe(now.toISOString());
    expect(evaluateMediaCompletion(liveRule("live"), joined)).toMatchObject({
      met: false,
      manualBlocked: true,
    });
    expect(evaluateMediaCompletion(liveRule("ended"), joined).met).toBe(true);
    // Missed, and nothing to watch afterwards: "Mark complete" is theirs.
    expect(evaluateMediaCompletion(liveRule("ended"), empty).manualBlocked).toBe(false);
  });
});

describe("the player's reports", () => {
  it("counts played stretches and skips seeks", () => {
    let clock = 0;
    const played: Array<[number, number]> = [];
    const positions: number[] = [];
    const sampler = createPlaybackSampler(
      {
        played: (start, end) => played.push([start, end]),
        position: (seconds) => positions.push(seconds),
      },
      () => clock,
    );
    sampler.sample(0, true);
    clock += 1000;
    sampler.sample(1, true);
    clock += 1000;
    sampler.sample(2, true);
    // Dragged to the end: a jump, not watching.
    clock += 500;
    sampler.sample(500, true);
    // A small jump forward faster than the clock: still a seek.
    clock += 250;
    sampler.sample(503, true);
    // Paused: the playhead didn't play.
    clock += 1000;
    sampler.sample(504, false);
    expect(played).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(positions.at(-1)).toBe(504);
  });
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("the lesson's completion control", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockPost.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  const state = (media: LessonProgressState["media"]): LessonProgressState => ({
    status: "in_progress",
    progressPct: 40,
    positionSeconds: 40,
    completedAt: null,
    lastSeenAt: null,
    media,
  });

  const render = (initial: LessonProgressState) => {
    act(() => {
      root.render(
        createElement(
          LessonProgressProvider,
          { lessonId: "018f0000-0000-7000-8000-0000000000a1", initialProgress: initial },
          createElement(MarkCompleteButton),
        ),
      );
    });
  };

  it("shows Watch 90% to complete with the share watched", () => {
    render(
      state({
        rule: "watch",
        requiredPct: 90,
        watchedPct: 40,
        durationSeconds: 100,
        watched: [[0, 40]],
        joinedLiveAt: null,
      }),
    );
    expect(container.textContent).toContain("Watch 90% to complete");
    expect(container.textContent).toContain("40% watched");
    expect(container.textContent).not.toContain("Mark complete");
    expect(container.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe(
      "40",
    );
  });

  it("keeps Mark complete until the player reports the length", () => {
    render(
      state({
        rule: "watch",
        requiredPct: 90,
        watchedPct: 0,
        durationSeconds: null,
        watched: [],
        joinedLiveAt: null,
      }),
    );
    expect(container.textContent).toContain("Mark complete");
  });

  it("asks a live class learner to join from the lesson", () => {
    render(
      state({
        rule: "live",
        requiredPct: 90,
        watchedPct: 0,
        durationSeconds: null,
        watched: [],
        joinedLiveAt: null,
      }),
    );
    expect(container.textContent).toContain(
      "Join the class from this page to complete this lesson.",
    );
  });
});
