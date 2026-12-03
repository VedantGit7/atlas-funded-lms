"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { BellRing, CalendarClock, Clapperboard, Link as LinkIcon } from "lucide-react";
import type { z } from "zod";
import type { studioLessonDetailSchema } from "@atlas/contracts/lessons/lesson-schemas";
import {
  DEFAULT_LIVE_CLASS_REMINDERS,
  LIVE_CLASS_DURATION_CHOICES,
  LIVE_CLASS_LIMITS,
  LIVE_CLASS_PROVIDER_LABELS,
  LIVE_CLASS_REMINDERS,
  detectMeetingProvider,
  formatLiveClassDuration,
  isSecureLink,
  liveClassProblem,
  readStoredLiveClass,
  utcToWallTime,
  wallTimeToUtc,
  type LiveClassInput,
  type LiveClassReminderKey,
} from "@atlas/contracts/lessons/live-class.contract";
import { ClientApiError, clientApi } from "../../../../lib/client-api";
import { useAcademyFormat } from "../../../../lib/format/academy-format-context";
import { inlineLessonPrimaryDarkButtonClassName } from "./inline-lesson-editor-shared";

type StudioLessonDetail = z.infer<typeof studioLessonDetailSchema>;

type LessonLiveWorkspaceProps = {
  lesson: StudioLessonDetail;
  editable: boolean;
  onSaved?: () => void;
};

/** The form as typed: every box is text until it's sent. */
type LiveForm = {
  date: string;
  time: string;
  timeZone: string;
  durationMinutes: number;
  meetingUrl: string;
  recordingUrl: string;
  instructions: string;
  reminders: LiveClassReminderKey[];
};

const fieldClassName =
  "w-full rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] px-3 py-2 text-sm text-[var(--admin-on-surface)] placeholder:text-[var(--admin-on-surface-variant)] focus:border-[var(--admin-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--admin-primary)]/30 disabled:cursor-not-allowed disabled:opacity-60";

const labelClassName = "mb-1.5 block text-sm font-medium text-[var(--admin-on-surface)]";
const hintClassName = "mt-1.5 text-xs leading-relaxed text-[var(--admin-on-surface-variant)]";

function liveOf(content: unknown): unknown {
  return content && typeof content === "object" && !Array.isArray(content)
    ? (content as Record<string, unknown>)["live"]
    : null;
}

function readForm(content: unknown, academyTimeZone: string): LiveForm {
  const live = readStoredLiveClass(liveOf(content), academyTimeZone);
  const wall = live?.startsAt ? utcToWallTime(new Date(live.startsAt), live.timeZone) : null;
  return {
    date: wall?.date ?? "",
    time: wall?.time ?? "",
    timeZone: live?.timeZone ?? academyTimeZone,
    durationMinutes: live?.durationMinutes ?? LIVE_CLASS_LIMITS.defaultDurationMinutes,
    meetingUrl: live?.meetingUrl ?? "",
    recordingUrl: live?.recordingUrl ?? "",
    instructions: live?.instructions ?? "",
    reminders: live ? live.reminders : [...DEFAULT_LIVE_CLASS_REMINDERS],
  };
}

function toInput(form: LiveForm): LiveClassInput {
  return {
    date: form.date,
    time: form.time,
    timeZone: form.timeZone,
    durationMinutes: form.durationMinutes,
    meetingUrl: form.meetingUrl.trim() || null,
    recordingUrl: form.recordingUrl.trim() || null,
    instructions: form.instructions.trim() || null,
    reminders: form.reminders,
  };
}

/** "Thursday 10 December 2026, 6:30 pm – 7:30 pm (India Standard Time)", as learners in that zone see it. */
function describeClass(form: LiveForm): string | null {
  const start = wallTimeToUtc(form.date, form.time, form.timeZone);
  if (!start) return null;
  const end = new Date(start.getTime() + form.durationMinutes * 60_000);
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone: form.timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: form.timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const zone =
    new Intl.DateTimeFormat("en-GB", { timeZone: form.timeZone, timeZoneName: "long" })
      .formatToParts(start)
      .find((part) => part.type === "timeZoneName")?.value ?? form.timeZone;
  const sameDay = day.format(start) === day.format(end);
  return `${day.format(start)}, ${clock.format(start)} – ${sameDay ? "" : `${day.format(end)}, `}${clock.format(end)} (${zone})`;
}

function zoneOffset(timeZone: string): string {
  try {
    return (
      new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" })
        .formatToParts(new Date())
        .find((part) => part.type === "timeZoneName")?.value ?? ""
    );
  } catch {
    return "";
  }
}

/**
 * Every time zone as "Asia/Kolkata (GMT+5:30)", by name so typing a city
 * jumps to it, with the academy's zone first.
 */
function zoneOptions(
  academyZone: string,
  current: string,
): Array<{ value: string; label: string }> {
  let names: string[];
  try {
    names = Intl.supportedValuesOf("timeZone");
  } catch {
    names = [];
  }
  const all = new Set([...names, "UTC", current]);
  all.delete(academyZone);
  const label = (zone: string) => {
    const offset = zoneOffset(zone);
    return `${zone.replace(/_/g, " ")}${offset ? ` (${offset})` : ""}`;
  };
  return [
    { value: academyZone, label: `${label(academyZone)}, the academy's zone` },
    ...[...all]
      .sort((left, right) => left.localeCompare(right, "en"))
      .map((zone) => ({ value: zone, label: label(zone) })),
  ];
}

function Section({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="space-y-4 border-t border-[var(--admin-border)] px-5 py-5 first:border-t-0">
      <legend className="sr-only">{title}</legend>
      <p
        aria-hidden="true"
        className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--admin-on-surface-variant)]"
      >
        <span className="text-[var(--admin-primary)]">{icon}</span>
        {title}
      </p>
      {children}
    </fieldset>
  );
}

/**
 * A live class lesson's details (QA review 1 C24, M46; review 2 H18; S3.6):
 * date, start time and time zone (required), length, meeting link, reminders,
 * the recording once it exists, and instructions. The time used to be
 * optional and stored with no time zone, with nothing else around it.
 */
export function LessonLiveWorkspace({ lesson, editable, onSaved }: LessonLiveWorkspaceProps) {
  const ids = {
    date: useId(),
    time: useId(),
    duration: useId(),
    zone: useId(),
    zoneHint: useId(),
    meeting: useId(),
    meetingHint: useId(),
    recording: useId(),
    recordingHint: useId(),
    instructions: useId(),
    reminderHint: useId(),
  };
  const academy = useAcademyFormat();
  const [form, setForm] = useState<LiveForm>(() => readForm(lesson.content, academy.timeZone));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setForm(readForm(lesson.content, academy.timeZone));
  }, [lesson.content, academy.timeZone]);

  const zones = useMemo(
    () => zoneOptions(academy.timeZone, form.timeZone),
    [academy.timeZone, form.timeZone],
  );

  const durations = useMemo(() => {
    const choices: number[] = [...LIVE_CLASS_DURATION_CHOICES];
    if (!choices.includes(form.durationMinutes)) choices.push(form.durationMinutes);
    return choices.sort((left, right) => left - right);
  }, [form.durationMinutes]);

  const meetingUrl = form.meetingUrl.trim();
  const provider =
    meetingUrl && isSecureLink(meetingUrl) ? detectMeetingProvider(meetingUrl) : null;
  const summary = describeClass(form);
  const disabled = !editable || saving;

  function update(patch: Partial<LiveForm>) {
    setForm((current) => ({ ...current, ...patch }));
    setError(null);
    setNotice(null);
  }

  function toggleReminder(key: LiveClassReminderKey, on: boolean) {
    update({
      reminders: on
        ? [...form.reminders.filter((existing) => existing !== key), key]
        : form.reminders.filter((existing) => existing !== key),
    });
  }

  async function save() {
    if (disabled) return;
    const input = toInput(form);
    const problem = liveClassProblem(input);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await clientApi.put(`/api/v1/lessons/${lesson.id}/live`, input, "lesson-live-class-save");
      setNotice(
        input.reminders.length > 0
          ? "Saved. Enrolled learners get the reminders you chose."
          : "Saved.",
      );
      onSaved?.();
    } catch (saveError) {
      setError(
        saveError instanceof ClientApiError
          ? saveError.message
          : "The class couldn't be saved. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby={`${ids.date}-heading`}
      className="@container overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)]"
    >
      <header className="border-b border-[var(--admin-border)] px-5 py-4">
        <h2
          id={`${ids.date}-heading`}
          className="text-sm font-semibold text-[var(--admin-on-surface)]"
        >
          Live class
        </h2>
        <p className="mt-1 text-sm text-[var(--admin-on-surface-variant)]">
          {summary ?? "Choose when the class starts. Learners see it in their own time zone."}
        </p>
      </header>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Section icon={<CalendarClock className="h-4 w-4" />} title="When">
          <div className="grid gap-4 @lg:grid-cols-3">
            <div>
              <label htmlFor={ids.date} className={labelClassName}>
                Date
              </label>
              <input
                id={ids.date}
                type="date"
                required
                className={fieldClassName}
                value={form.date}
                disabled={disabled}
                onChange={(event) => {
                  update({ date: event.target.value });
                }}
              />
            </div>
            <div>
              <label htmlFor={ids.time} className={labelClassName}>
                Start time
              </label>
              <input
                id={ids.time}
                type="time"
                required
                className={fieldClassName}
                value={form.time}
                disabled={disabled}
                onChange={(event) => {
                  update({ time: event.target.value });
                }}
              />
            </div>
            <div>
              <label htmlFor={ids.duration} className={labelClassName}>
                Length
              </label>
              <select
                id={ids.duration}
                className={fieldClassName}
                value={form.durationMinutes}
                disabled={disabled}
                onChange={(event) => {
                  update({ durationMinutes: Number(event.target.value) });
                }}
              >
                {durations.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {formatLiveClassDuration(minutes)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor={ids.zone} className={labelClassName}>
              Time zone
            </label>
            <select
              id={ids.zone}
              aria-describedby={ids.zoneHint}
              className={fieldClassName}
              value={form.timeZone}
              disabled={disabled}
              onChange={(event) => {
                update({ timeZone: event.target.value });
              }}
            >
              {zones.map((zone) => (
                <option key={zone.value} value={zone.value}>
                  {zone.label}
                </option>
              ))}
            </select>
            <p id={ids.zoneHint} className={hintClassName}>
              The zone the date and time above are in. Learners elsewhere see the class in their own
              time.
            </p>
          </div>
        </Section>

        <Section icon={<LinkIcon className="h-4 w-4" />} title="Where">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={ids.meeting}
                className="text-sm font-medium text-[var(--admin-on-surface)]"
              >
                Meeting link
              </label>
              {provider ? (
                <span className="rounded-full bg-[var(--admin-surface-high)] px-2.5 py-0.5 text-xs font-medium text-[var(--admin-on-surface)]">
                  {provider === "custom" ? "Meeting link" : LIVE_CLASS_PROVIDER_LABELS[provider]}
                </span>
              ) : null}
            </div>
            <input
              id={ids.meeting}
              type="url"
              inputMode="url"
              autoComplete="off"
              aria-describedby={ids.meetingHint}
              className={fieldClassName}
              placeholder="https://zoom.us/j/…"
              value={form.meetingUrl}
              disabled={disabled}
              onChange={(event) => {
                update({ meetingUrl: event.target.value });
              }}
            />
            <p id={ids.meetingHint} className={hintClassName}>
              {meetingUrl
                ? `Learners can join from ${String(LIVE_CLASS_LIMITS.joinOpensMinutes)} minutes before the start.`
                : "Create the meeting in Zoom, Google Meet or Teams and paste its link. Until you do, learners see that the link is coming."}
            </p>
          </div>
          <div>
            <label htmlFor={ids.instructions} className={labelClassName}>
              Instructions for learners{" "}
              <span className="font-normal text-[var(--admin-on-surface-variant)]">(optional)</span>
            </label>
            <textarea
              id={ids.instructions}
              rows={3}
              maxLength={LIVE_CLASS_LIMITS.maxTextLength}
              className={`${fieldClassName} resize-y`}
              placeholder="For example: have your trading platform open, and keep your camera off."
              value={form.instructions}
              disabled={disabled}
              onChange={(event) => {
                update({ instructions: event.target.value });
              }}
            />
          </div>
        </Section>

        <Section icon={<BellRing className="h-4 w-4" />} title="Reminders">
          <div
            role="group"
            aria-describedby={ids.reminderHint}
            className="flex flex-wrap gap-x-6 gap-y-3"
          >
            {LIVE_CLASS_REMINDERS.map((reminder) => (
              <label
                key={reminder.key}
                className="flex cursor-pointer items-center gap-2 text-sm text-[var(--admin-on-surface)]"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-[var(--admin-border)] accent-[var(--admin-primary)]"
                  checked={form.reminders.includes(reminder.key)}
                  disabled={disabled}
                  onChange={(event) => {
                    toggleReminder(reminder.key, event.target.checked);
                  }}
                />
                {reminder.label}
              </label>
            ))}
          </div>
          <p id={ids.reminderHint} className={hintClassName}>
            Learners enrolled in the course get a notice and an email. Each learner can turn these
            off in their notification settings.
          </p>
        </Section>

        <Section icon={<Clapperboard className="h-4 w-4" />} title="After the class">
          <div>
            <label htmlFor={ids.recording} className={labelClassName}>
              Recording link{" "}
              <span className="font-normal text-[var(--admin-on-surface-variant)]">(optional)</span>
            </label>
            <input
              id={ids.recording}
              type="url"
              inputMode="url"
              autoComplete="off"
              aria-describedby={ids.recordingHint}
              className={fieldClassName}
              placeholder="https://…"
              value={form.recordingUrl}
              disabled={disabled}
              onChange={(event) => {
                update({ recordingUrl: event.target.value });
              }}
            />
            <p id={ids.recordingHint} className={hintClassName}>
              Learners see it on this lesson once the class has ended.
            </p>
          </div>
        </Section>

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--admin-border)] px-5 py-4">
          <button
            type="submit"
            className={inlineLessonPrimaryDarkButtonClassName}
            disabled={disabled}
          >
            {saving ? "Saving…" : "Save class"}
          </button>
          {error ? (
            <p role="alert" className="text-sm text-[var(--admin-danger)]">
              {error}
            </p>
          ) : notice ? (
            <p role="status" className="text-sm text-[var(--admin-on-surface-variant)]">
              {notice}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
