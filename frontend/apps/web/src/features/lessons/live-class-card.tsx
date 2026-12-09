"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CalendarPlus, ChevronDown, ExternalLink, PlayCircle, Video } from "lucide-react";
import type { z } from "zod";
import type { lessonPlayerContentSchema } from "@atlas/contracts/lessons/lesson-schemas";
import {
  LIVE_CLASS_LIMITS,
  LIVE_CLASS_PROVIDER_LABELS,
  buildLiveClassIcs,
  describeTimeUntil,
  formatLiveClassDuration,
  googleCalendarUrl,
  liveClassPhase,
  outlookCalendarUrl,
  type LiveClassCalendarEvent,
} from "@atlas/contracts/lessons/live-class.contract";
import { currentAcademyFormat } from "../../lib/format/academy-format";
import { useOptionalLessonProgress } from "./lesson-progress-context";
import { TrackedLessonVideo } from "./tracked-media";
import { videoEmbedSrc } from "./video-links";

type LessonPlayerContent = z.infer<typeof lessonPlayerContentSchema>;
export type LiveDetails = Extract<LessonPlayerContent, { kind: "live" }>["live"];

const cardClassName = "space-y-4 rounded-xl border border-border bg-card p-5";
const primaryActionClassName =
  "inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";
const secondaryActionClassName =
  "inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";
const menuItemClassName =
  "block w-full rounded-md px-3 py-2 text-left text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function zoneName(timeZone: string, at: Date, style: "long" | "short"): string {
  try {
    return (
      new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: style })
        .formatToParts(at)
        .find((part) => part.type === "timeZoneName")?.value ?? timeZone
    );
  } catch {
    return timeZone;
  }
}

/** "Thursday 31 December 2026", "6:30 pm – 7:30 pm" in one time zone. */
function describeWhen(start: Date, end: Date, timeZone: string, locale: string) {
  const day = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const clock = new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit" });
  const sameDay = day.format(start) === day.format(end);
  return {
    day: day.format(start),
    hours: sameDay
      ? `${clock.format(start)} – ${clock.format(end)}`
      : `${clock.format(start)} – ${day.format(end)}, ${clock.format(end)}`,
    start: clock.format(start),
  };
}

function minutesBetween(from: number, to: number): number {
  return Math.max(0, Math.ceil((to - from) / 60_000));
}

function PhaseBadge({ phase }: { phase: "upcoming" | "open" | "live" | "ended" }) {
  if (phase === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive px-2.5 py-0.5 text-xs font-semibold text-destructive-foreground">
        <span
          className="h-1.5 w-1.5 rounded-full bg-destructive-foreground motion-safe:animate-pulse"
          aria-hidden="true"
        />
        Live now
      </span>
    );
  }
  const label = phase === "open" ? "Starting soon" : phase === "ended" ? "Ended" : "Upcoming";
  const tone = phase === "open" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground";
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
  );
}

function AddToCalendar({ event }: { event: LiveClassCalendarEvent }) {
  function downloadIcs() {
    const blob = new Blob([buildLiveClassIcs(event)], { type: "text/calendar;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = `${
      event.title
        .replace(/[^\w-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .toLowerCase() || "live-class"
    }.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(href);
    }, 1000);
  }

  return (
    <details className="group relative">
      <summary
        className={`${secondaryActionClassName} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
      >
        <CalendarPlus className="h-4 w-4" aria-hidden="true" />
        Add to calendar
        <ChevronDown
          className="h-4 w-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </summary>
      <div className="mt-2 w-56 rounded-lg border border-border bg-card p-1 shadow-sm">
        <a
          href={googleCalendarUrl(event)}
          target="_blank"
          rel="noopener noreferrer"
          className={menuItemClassName}
        >
          Google Calendar
        </a>
        <a
          href={outlookCalendarUrl(event)}
          target="_blank"
          rel="noopener noreferrer"
          className={menuItemClassName}
        >
          Outlook
        </a>
        <button type="button" className={menuItemClassName} onClick={downloadIcs}>
          Apple Calendar or other (.ics)
        </button>
      </div>
    </details>
  );
}

/**
 * A live class as it stands at `now` (QA review 1 C24, M46; review 2 H18;
 * S3.6): the time in the learner's own time zone, a countdown, Join from 15
 * minutes before the start, Add to calendar, and the recording once it's over.
 *
 * `viewerZone` is the learner's time zone (the browser's by default).
 */
export function LiveSessionCard({
  live,
  now,
  title = "Live class",
  pageUrl = null,
  viewerZone = viewerTimeZone(),
  onJoin,
  recording = null,
}: {
  live: LiveDetails;
  now: number;
  title?: string;
  pageUrl?: string | null;
  viewerZone?: string;
  /** Called when the learner opens the join link (it counts as attending). */
  onJoin?: () => void;
  /** The recording played in the page, when it's a YouTube or Vimeo video. */
  recording?: ReactNode;
}) {
  const phase = live ? liveClassPhase(live, now) : "unscheduled";
  const providerName =
    live?.provider && live.provider !== "custom" ? LIVE_CLASS_PROVIDER_LABELS[live.provider] : null;

  if (!live || phase === "unscheduled" || !live.startsAt) {
    return (
      <section className={cardClassName} aria-label="Live class">
        <Heading />
        <p className="text-sm text-muted-foreground">
          The time for this class hasn&apos;t been set yet.
        </p>
        {live?.instructions ? (
          <p className="text-sm text-muted-foreground">{live.instructions}</p>
        ) : null}
        {!live?.meetingUrl ? (
          <p className="text-sm text-muted-foreground">The join link will appear here.</p>
        ) : null}
      </section>
    );
  }

  const start = new Date(live.startsAt);
  const end = new Date(live.endsAt ?? start.getTime() + live.durationMinutes * 60_000);
  const locale = currentAcademyFormat().locale;
  const local = describeWhen(start, end, viewerZone, locale);
  const sameZone = zoneName(viewerZone, start, "long") === zoneName(live.timeZone, start, "long");
  const classTime = sameZone ? null : describeWhen(start, end, live.timeZone, locale);
  const startMs = start.getTime();
  const endMs = end.getTime();

  const timing =
    phase === "upcoming" || phase === "open"
      ? `Starts ${describeTimeUntil(minutesBetween(now, startMs))}`
      : phase === "live"
        ? `Ends ${describeTimeUntil(minutesBetween(now, endMs))}`
        : null;

  const description = [
    live.instructions,
    live.meetingUrl ? `Join: ${live.meetingUrl}` : null,
    pageUrl ? `Lesson: ${pageUrl}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
  const calendarEvent: LiveClassCalendarEvent = {
    uid: `${title}-${live.startsAt}`.replace(/\s+/g, "-") + "@live-class",
    title,
    startsAt: start,
    endsAt: end,
    description,
    location: live.meetingUrl ?? pageUrl ?? "",
    url: pageUrl,
  };

  return (
    <section className={cardClassName} aria-label="Live class">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading />
        <PhaseBadge phase={phase} />
      </div>

      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">{local.day}</p>
        <p className="text-sm text-foreground">
          {local.hours}{" "}
          <span className="text-muted-foreground">({zoneName(viewerZone, start, "short")})</span>
          <span className="text-muted-foreground">
            {" "}
            · {formatLiveClassDuration(live.durationMinutes)}
            {providerName ? ` · on ${providerName}` : ""}
          </span>
        </p>
        {classTime ? (
          <p className="text-xs text-muted-foreground">
            That&apos;s {classTime.start} on {classTime.day} in{" "}
            {zoneName(live.timeZone, start, "long")}, the class&apos;s time zone.
          </p>
        ) : null}
        {timing ? (
          <p className="text-sm font-medium text-primary" aria-live="polite">
            {timing}
          </p>
        ) : null}
      </div>

      {live.instructions ? (
        <p className="text-sm text-muted-foreground">{live.instructions}</p>
      ) : null}

      {phase === "ended" ? (
        live.recordingUrl && recording ? (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">Recording</h3>
            {recording}
          </div>
        ) : live.recordingUrl ? (
          <a
            href={live.recordingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={primaryActionClassName}
          >
            <PlayCircle className="h-4 w-4" aria-hidden="true" />
            Watch the recording
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">
            This class has ended. If a recording is shared, it will appear here.
          </p>
        )
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          {live.meetingUrl && (phase === "open" || phase === "live") ? (
            <a
              href={live.meetingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={primaryActionClassName}
              onClick={onJoin}
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Join live class
            </a>
          ) : null}
          {phase !== "live" ? <AddToCalendar event={calendarEvent} /> : null}
        </div>
      )}

      {phase === "upcoming" ? (
        <p className="text-sm text-muted-foreground">
          {live.meetingUrl
            ? `The join link opens ${String(LIVE_CLASS_LIMITS.joinOpensMinutes)} minutes before the class starts.`
            : "The join link will appear here."}
        </p>
      ) : null}
      {(phase === "open" || phase === "live") && !live.meetingUrl ? (
        <p className="text-sm text-muted-foreground">The join link will appear here.</p>
      ) : null}
    </section>
  );
}

function Heading() {
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden="true" className="text-primary">
        <Video className="h-5 w-5" />
      </span>
      <h2 className="text-base font-semibold text-foreground">Live class</h2>
    </div>
  );
}

/**
 * The current time, ticking. Null on the server and in the first browser
 * render: times are shown in the learner's own time zone, which the server
 * can't know, so they appear once the page is running in the browser.
 */
function useNow(intervalMs: number): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, intervalMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [intervalMs]);
  return now;
}

export function LiveSession({ live, title }: { live: LiveDetails; title: string }) {
  const now = useNow(30_000);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  useEffect(() => {
    setPageUrl(window.location.href);
  }, []);
  const lesson = useOptionalLessonProgress();
  const reportLivePhase = lesson?.reportLivePhase;
  const phase = live && now !== null ? liveClassPhase(live, now) : null;
  useEffect(() => {
    if (phase && reportLivePhase) reportLivePhase(phase);
  }, [phase, reportLivePhase]);

  if (now === null) {
    return (
      <section className={cardClassName} aria-label="Live class" aria-busy="true">
        <Heading />
        <p className="text-sm text-muted-foreground">Loading the class time…</p>
      </section>
    );
  }

  const recordingUrl = live?.recordingUrl ?? null;
  return (
    <LiveSessionCard
      live={live}
      now={now}
      title={title}
      pageUrl={pageUrl}
      {...(lesson ? { onJoin: lesson.joinLive } : {})}
      recording={
        recordingUrl && videoEmbedSrc(recordingUrl) ? (
          <TrackedLessonVideo
            url={recordingUrl}
            title={`${title}: recording`}
            className="aspect-video w-full rounded-lg border border-border"
          />
        ) : null
      }
    />
  );
}
