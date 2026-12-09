"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { resumeFromSeconds } from "@atlas/contracts/lessons/lesson-watch.contract";
import { useOptionalLessonProgress, type PlaybackTracker } from "./lesson-progress-context";
import { LessonVideoEmbed } from "./lesson-video-embed";
import { videoEmbedSrc } from "./video-links";

/**
 * Lesson players that report what was played (owner, 9 Dec 2026), so a video
 * or audio lesson completes once enough of it has been watched.
 *
 * YouTube and Vimeo are followed through their players' own message channel
 * (window.postMessage), the same one their script libraries use, so no
 * outside script is loaded and the security policy is unchanged. Audio is an
 * ordinary <audio> element. Outside a learner's lesson (the Studio preview)
 * they're the plain players.
 */

const YOUTUBE_ORIGIN = /^https:\/\/www\.youtube(?:-nocookie)?\.com$/;
const VIMEO_ORIGIN = "https://player.vimeo.com";

/** Turns playhead reports into the stretches actually played. */
export function createPlaybackSampler(
  tracker: Pick<PlaybackTracker, "played" | "position">,
  clock: () => number = () => performance.now(),
) {
  let last: { at: number; wall: number } | null = null;
  return {
    sample(at: number, playing: boolean) {
      if (!Number.isFinite(at) || at < 0) return;
      const wall = clock();
      if (last && playing) {
        const moved = at - last.at;
        const elapsed = (wall - last.wall) / 1000;
        // Counted only when the playhead moved forward about as fast as the
        // clock (up to 2× speed): a jump forward is a seek, not watching.
        if (moved > 0 && moved <= 4 && moved <= elapsed * 2.2 + 0.75) {
          tracker.played(last.at, at);
        }
      }
      last = { at, wall };
      tracker.position(at);
    },
    reset() {
      last = null;
    },
  };
}

function parseMessage(data: unknown): Record<string, unknown> | null {
  let value = data;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return mounted;
}

type TrackedVideoProps = {
  url: string;
  title: string;
  className: string;
  /** Shown when the link isn't a YouTube or Vimeo video. */
  fallback?: ReactNode;
};

/**
 * A YouTube or Vimeo video that reports what's played to the lesson. Starts
 * where the learner stopped last time.
 */
export function TrackedLessonVideo({ url, title, className, fallback = null }: TrackedVideoProps) {
  const lesson = useOptionalLessonProgress();
  const mounted = useMounted();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const embed = videoEmbedSrc(url);
  const tracker = lesson?.playback ?? null;
  const tracking = Boolean(tracker && lesson?.progress.media);
  const [startAt] = useState(() =>
    resumeFromSeconds(tracker?.resumeFrom ?? null, lesson?.mediaDurationSeconds ?? null),
  );

  useEffect(() => {
    const frame = frameRef.current;
    if (!tracking || !tracker || !frame || !embed) return;
    const sampler = createPlaybackSampler(tracker);

    if (embed.provider === "youtube") {
      let ready = false;
      let playing = false;
      const send = (message: Record<string, unknown>) => {
        frame.contentWindow?.postMessage(JSON.stringify(message), "https://www.youtube.com");
      };
      const listen = () => {
        send({ event: "listening", id: 1, channel: "widget" });
      };
      // The player answers once it has loaded; ask until it does.
      const poll = window.setInterval(() => {
        if (ready) {
          window.clearInterval(poll);
          return;
        }
        listen();
      }, 500);
      const onMessage = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || !YOUTUBE_ORIGIN.test(event.origin)) return;
        const message = parseMessage(event.data);
        if (!message) return;
        ready = true;
        const info = parseMessage(message["info"]);
        if (!info) return;
        const duration = num(info["duration"]);
        if (duration && duration > 0) tracker.ready(duration);
        const state = num(info["playerState"]);
        if (state !== null) {
          const wasPlaying = playing;
          playing = state === 1;
          // Paused (2) or ended (0): save now rather than in 15 seconds.
          if (wasPlaying && !playing) tracker.flush();
          if (state === 1 && !wasPlaying) sampler.reset();
        }
        const at = num(info["currentTime"]);
        if (at !== null) sampler.sample(at, playing);
      };
      window.addEventListener("message", onMessage);
      frame.addEventListener("load", listen);
      return () => {
        window.clearInterval(poll);
        window.removeEventListener("message", onMessage);
        frame.removeEventListener("load", listen);
      };
    }

    let playing = false;
    const send = (message: Record<string, unknown>) => {
      frame.contentWindow?.postMessage(JSON.stringify(message), VIMEO_ORIGIN);
    };
    const subscribe = () => {
      for (const name of ["timeupdate", "play", "pause", "ended", "seeked"]) {
        send({ method: "addEventListener", value: name });
      }
      send({ method: "getDuration" });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== VIMEO_ORIGIN) return;
      const message = parseMessage(event.data);
      if (!message) return;
      const name = message["event"];
      if (name === "ready") {
        subscribe();
        return;
      }
      if (message["method"] === "getDuration") {
        const duration = num(message["value"]);
        if (duration && duration > 0) tracker.ready(duration);
        return;
      }
      const data = parseMessage(message["data"]);
      if (name === "play") {
        playing = true;
        sampler.reset();
      } else if (name === "pause" || name === "ended") {
        playing = false;
        tracker.flush();
      } else if (name === "seeked") {
        sampler.reset();
      }
      if (name === "timeupdate" && data) {
        const duration = num(data["duration"]);
        if (duration && duration > 0) tracker.ready(duration);
        const at = num(data["seconds"]);
        if (at !== null) sampler.sample(at, playing);
      }
    };
    window.addEventListener("message", onMessage);
    frame.addEventListener("load", subscribe);
    return () => {
      window.removeEventListener("message", onMessage);
      frame.removeEventListener("load", subscribe);
    };
  }, [embed?.provider, embed?.src, mounted, tracker, tracking]);

  if (!embed) return <>{fallback}</>;
  if (!tracking) {
    return (
      <LessonVideoEmbed provider={embed.provider} url={url} title={title} className={className} />
    );
  }
  // The address carries this page's origin, which the server doesn't know:
  // the frame appears once the page runs in the browser.
  if (!mounted) return <div className={`${className} bg-muted`} aria-hidden="true" />;

  const src =
    embed.provider === "youtube"
      ? `${embed.src}&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}${
          startAt > 0 ? `&start=${String(startAt)}` : ""
        }`
      : `${embed.src}${startAt > 0 ? `#t=${String(startAt)}s` : ""}`;

  return (
    <iframe
      ref={frameRef}
      title={title}
      className={className}
      src={src}
      referrerPolicy="strict-origin-when-cross-origin"
      allow={
        embed.provider === "youtube"
          ? "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          : "autoplay; fullscreen; picture-in-picture"
      }
      allowFullScreen
    />
  );
}

/** An audio file that reports what's played to the lesson. */
export function TrackedAudio({
  src,
  label,
  className,
  children,
}: {
  src: string;
  label: string;
  className: string;
  children?: ReactNode;
}) {
  const lesson = useOptionalLessonProgress();
  const audioRef = useRef<HTMLAudioElement>(null);
  const tracker = lesson?.progress.media ? lesson.playback : null;
  const [startAt] = useState(() =>
    resumeFromSeconds(tracker?.resumeFrom ?? null, lesson?.mediaDurationSeconds ?? null),
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !tracker) return;
    const sampler = createPlaybackSampler(tracker);
    const onMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        tracker.ready(audio.duration, "audio");
        if (startAt > 0 && audio.currentTime < 1 && startAt < audio.duration - 10) {
          audio.currentTime = startAt;
        }
      }
    };
    const onTime = () => {
      sampler.sample(audio.currentTime, !audio.paused && !audio.seeking);
    };
    const onStop = () => {
      sampler.reset();
      tracker.flush();
    };
    const onSeek = () => {
      sampler.reset();
    };
    if (audio.readyState >= 1) onMetadata();
    audio.addEventListener("loadedmetadata", onMetadata);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("pause", onStop);
    audio.addEventListener("ended", onStop);
    audio.addEventListener("seeking", onSeek);
    return () => {
      audio.removeEventListener("loadedmetadata", onMetadata);
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("pause", onStop);
      audio.removeEventListener("ended", onStop);
      audio.removeEventListener("seeking", onSeek);
    };
  }, [startAt, tracker]);

  return (
    <audio
      ref={audioRef}
      controls
      preload="metadata"
      src={src}
      className={className}
      aria-label={label}
    >
      {children}
    </audio>
  );
}
