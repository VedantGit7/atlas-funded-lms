/**
 * A live class lesson (QA review 1 C24, M46; review 2 H18; S3.6).
 *
 * The lesson used to save with no date or time, kept the time as a bare
 * "2026-12-30T18:00" with no time zone, and had no length, reminders,
 * recording or calendar. Now the author picks a date, a start time and a time
 * zone (the academy's by default), and the class is stored as one exact
 * moment (`startsAt`, UTC) plus what the author typed. Learners see it in
 * their own time zone.
 *
 * Shared by the API and the browser: the editor checks a class with the same
 * rules the server applies, and the learner card works out "starts in 2 hours",
 * "Live now" and the calendar links from the same functions.
 */

export const LIVE_CLASS_LIMITS = {
  minDurationMinutes: 15,
  maxDurationMinutes: 480,
  defaultDurationMinutes: 60,
  /** Learners can join from this long before the start. */
  joinOpensMinutes: 15,
  maxTextLength: 2000,
} as const;

export const LIVE_CLASS_REMINDERS = [
  { key: "1d", minutesBefore: 24 * 60, label: "1 day before" },
  { key: "1h", minutesBefore: 60, label: "1 hour before" },
  { key: "15m", minutesBefore: 15, label: "15 minutes before" },
] as const;

export type LiveClassReminderKey = (typeof LIVE_CLASS_REMINDERS)[number]["key"];

export const LIVE_CLASS_REMINDER_KEYS = LIVE_CLASS_REMINDERS.map((reminder) => reminder.key) as [
  LiveClassReminderKey,
  ...LiveClassReminderKey[],
];

export const DEFAULT_LIVE_CLASS_REMINDERS: LiveClassReminderKey[] = ["1d", "1h"];

export const LIVE_CLASS_PROVIDERS = ["zoom", "meet", "teams", "webex", "custom"] as const;
export type LiveClassProvider = (typeof LIVE_CLASS_PROVIDERS)[number];

export const LIVE_CLASS_PROVIDER_LABELS: Record<LiveClassProvider, string> = {
  zoom: "Zoom",
  meet: "Google Meet",
  teams: "Microsoft Teams",
  webex: "Webex",
  custom: "Other",
};

/** Length choices offered in the editor; any whole number in range is allowed. */
export const LIVE_CLASS_DURATION_CHOICES = [30, 45, 60, 90, 120, 180] as const;

// ---------------------------------------------------------------------------
// Meeting links
// ---------------------------------------------------------------------------

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Which service a meeting link belongs to, from its address. */
export function detectMeetingProvider(url: string): LiveClassProvider {
  const host = hostOf(url);
  if (!host) return "custom";
  const on = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  if (on("zoom.us") || on("zoom.com") || on("zoomgov.com")) return "zoom";
  if (on("meet.google.com")) return "meet";
  if (on("teams.microsoft.com") || on("teams.live.com")) return "teams";
  if (on("webex.com")) return "webex";
  return "custom";
}

/** An https link (meeting or recording), or null. */
export function isSecureLink(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Time zones
// ---------------------------------------------------------------------------

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

type WallParts = { year: number; month: number; day: number; hour: number; minute: number };

function zonedParts(date: Date, timeZone: string): WallParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour") % 24,
    minute: read("minute"),
  };
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;

/**
 * The exact moment "2026-12-10" "18:30" is in a time zone, or null when the
 * date or time isn't real. A time skipped by a clock change resolves to the
 * moment just after the change.
 */
export function wallTimeToUtc(date: string, time: string, timeZone: string): Date | null {
  const dateMatch = DATE_PATTERN.exec(date);
  const timeMatch = TIME_PATTERN.exec(time);
  if (!dateMatch || !timeMatch || !isValidTimeZone(timeZone)) return null;
  const [year, month, day] = [Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3])];
  const [hour, minute] = [Number(timeMatch[1]), Number(timeMatch[2])];
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  // Reject 31 February and the like.
  const check = new Date(desired);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;

  let guess = desired;
  for (let step = 0; step < 4; step += 1) {
    const parts = zonedParts(new Date(guess), timeZone);
    const actual = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    const delta = desired - actual;
    if (delta === 0) break;
    guess += delta;
  }
  return new Date(guess);
}

/** The date and time a moment shows on a clock in a time zone. */
export function utcToWallTime(at: Date, timeZone: string): { date: string; time: string } {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const parts = zonedParts(at, zone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    date: `${String(parts.year).padStart(4, "0")}-${pad(parts.month)}-${pad(parts.day)}`,
    time: `${pad(parts.hour)}:${pad(parts.minute)}`,
  };
}

// ---------------------------------------------------------------------------
// What the editor sends, and what is stored
// ---------------------------------------------------------------------------

/**
 * What the editor sends (`PUT /api/v1/lessons/:id/live`). The request schema
 * is in live-class.schemas.ts, so the learner's lesson page, which uses the
 * functions here, doesn't load the validation library.
 */
export type LiveClassInput = {
  /** "2026-12-10", in the class's time zone. */
  date: string;
  /** "18:30", in the class's time zone. */
  time: string;
  timeZone: string;
  durationMinutes: number;
  meetingUrl: string | null;
  recordingUrl: string | null;
  instructions: string | null;
  reminders: LiveClassReminderKey[];
};

/** A live class as stored in the lesson's content (`content_json.live`). */
export type StoredLiveClass = {
  /** The start, as an exact moment (ISO, UTC). Null only for classes saved before S3.6 without a time. */
  startsAt: string | null;
  /** The class's time zone (IANA). */
  timeZone: string;
  durationMinutes: number;
  meetingUrl: string | null;
  provider: LiveClassProvider | null;
  recordingUrl: string | null;
  instructions: string | null;
  reminders: LiveClassReminderKey[];
};

function cleanText(value: string | null | undefined): string | null {
  const text = value?.trim() ?? "";
  return text ? text : null;
}

/** What's wrong with a class the author entered, in words for the author; null when it can be saved. */
export function liveClassProblem(input: LiveClassInput): string | null {
  if (!DATE_PATTERN.test(input.date.trim())) return "Choose the date of the class.";
  if (!TIME_PATTERN.test(input.time.trim())) return "Choose the time the class starts.";
  if (!isValidTimeZone(input.timeZone.trim())) return "Choose the class's time zone.";
  if (!wallTimeToUtc(input.date.trim(), input.time.trim(), input.timeZone.trim())) {
    return "That date isn't a real day. Choose the date again.";
  }
  const { minDurationMinutes, maxDurationMinutes } = LIVE_CLASS_LIMITS;
  if (
    !Number.isInteger(input.durationMinutes) ||
    input.durationMinutes < minDurationMinutes ||
    input.durationMinutes > maxDurationMinutes
  ) {
    return `A class can last from ${String(minDurationMinutes)} minutes to ${String(maxDurationMinutes / 60)} hours.`;
  }
  const meetingUrl = cleanText(input.meetingUrl);
  if (meetingUrl && !isSecureLink(meetingUrl)) {
    return "The meeting link must be a full address starting with https://.";
  }
  const recordingUrl = cleanText(input.recordingUrl);
  if (recordingUrl && !isSecureLink(recordingUrl)) {
    return "The recording link must be a full address starting with https://.";
  }
  if (new Set(input.reminders).size !== input.reminders.length) return "Choose each reminder once.";
  return null;
}

/** The class to store, or the reason it can't be saved. */
export function normalizeLiveClass(
  input: LiveClassInput,
): { ok: true; live: StoredLiveClass } | { ok: false; message: string } {
  const problem = liveClassProblem(input);
  if (problem) return { ok: false, message: problem };
  const timeZone = input.timeZone.trim();
  const startsAt = wallTimeToUtc(input.date.trim(), input.time.trim(), timeZone);
  if (!startsAt) return { ok: false, message: "Choose the date of the class." };
  const meetingUrl = cleanText(input.meetingUrl);
  const order = new Map(LIVE_CLASS_REMINDER_KEYS.map((key, index) => [key, index]));
  return {
    ok: true,
    live: {
      startsAt: startsAt.toISOString(),
      timeZone,
      durationMinutes: input.durationMinutes,
      meetingUrl,
      provider: meetingUrl ? detectMeetingProvider(meetingUrl) : null,
      recordingUrl: cleanText(input.recordingUrl),
      instructions: cleanText(input.instructions),
      reminders: [...input.reminders].sort(
        (left, right) => (order.get(left) ?? 0) - (order.get(right) ?? 0),
      ),
    },
  };
}

const ZONED_TIMESTAMP = /(?:z|[+-]\d{2}:?\d{2})$/i;
const LOCAL_TIMESTAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;

function readStart(live: Record<string, unknown>, timeZone: string): string | null {
  const startsAt = live["startsAt"];
  if (typeof startsAt === "string" && !Number.isNaN(Date.parse(startsAt))) {
    return new Date(startsAt).toISOString();
  }
  // Before S3.6: "scheduledAt", usually a bare "2026-12-30T18:00" from a
  // datetime box, which is read in the academy's time zone.
  const legacy = typeof live["scheduledAt"] === "string" ? live["scheduledAt"].trim() : "";
  if (!legacy) return null;
  if (ZONED_TIMESTAMP.test(legacy)) {
    return Number.isNaN(Date.parse(legacy)) ? null : new Date(legacy).toISOString();
  }
  const local = LOCAL_TIMESTAMP.exec(legacy);
  if (!local?.[1] || !local[2]) return null;
  return wallTimeToUtc(local[1], local[2], timeZone)?.toISOString() ?? null;
}

/**
 * A stored class, read safely: classes saved before S3.6 (no zone, no length)
 * come back with the academy's zone and an hour's length.
 */
export function readStoredLiveClass(
  value: unknown,
  academyTimeZone = "UTC",
): StoredLiveClass | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const live = value as Record<string, unknown>;
  const text = (key: string) => (typeof live[key] === "string" ? cleanText(live[key]) : null);
  const storedZone = text("timeZone");
  const timeZone =
    storedZone && isValidTimeZone(storedZone)
      ? storedZone
      : isValidTimeZone(academyTimeZone)
        ? academyTimeZone
        : "UTC";
  const duration = live["durationMinutes"];
  const durationMinutes =
    typeof duration === "number" &&
    Number.isInteger(duration) &&
    duration >= LIVE_CLASS_LIMITS.minDurationMinutes &&
    duration <= LIVE_CLASS_LIMITS.maxDurationMinutes
      ? duration
      : LIVE_CLASS_LIMITS.defaultDurationMinutes;
  const rawMeeting = text("meetingUrl");
  const meetingUrl = rawMeeting && isSecureLink(rawMeeting) ? rawMeeting : null;
  const rawRecording = text("recordingUrl");
  const reminders = Array.isArray(live["reminders"])
    ? LIVE_CLASS_REMINDER_KEYS.filter((key) => (live["reminders"] as unknown[]).includes(key))
    : [...DEFAULT_LIVE_CLASS_REMINDERS];
  return {
    startsAt: readStart(live, timeZone),
    timeZone,
    durationMinutes,
    meetingUrl,
    provider: meetingUrl ? detectMeetingProvider(meetingUrl) : null,
    recordingUrl: rawRecording && isSecureLink(rawRecording) ? rawRecording : null,
    instructions: text("instructions"),
    reminders,
  };
}

// ---------------------------------------------------------------------------
// Where a class stands
// ---------------------------------------------------------------------------

export type LiveClassPhase = "unscheduled" | "upcoming" | "open" | "live" | "ended";

export function liveClassEnd(live: { startsAt: string | null; durationMinutes: number }) {
  return live.startsAt ? new Date(Date.parse(live.startsAt) + live.durationMinutes * 60_000) : null;
}

/**
 * - `upcoming`: more than 15 minutes away; the join link isn't open yet.
 * - `open`: within 15 minutes of the start; learners can join.
 * - `live`: under way.
 * - `ended`: over; the recording, if any, is shown.
 */
export function liveClassPhase(
  live: { startsAt: string | null; durationMinutes: number },
  now: number,
): LiveClassPhase {
  if (!live.startsAt) return "unscheduled";
  const start = Date.parse(live.startsAt);
  if (Number.isNaN(start)) return "unscheduled";
  if (now < start - LIVE_CLASS_LIMITS.joinOpensMinutes * 60_000) return "upcoming";
  if (now < start) return "open";
  if (now < start + live.durationMinutes * 60_000) return "live";
  return "ended";
}

/** "in 3 days", "in about 2 hours", "in 15 minutes", "now". */
export function describeTimeUntil(minutes: number): string {
  if (minutes <= 0) return "now";
  if (minutes < 60) return minutes === 1 ? "in 1 minute" : `in ${String(minutes)} minutes`;
  const hours = Math.round(minutes / 60);
  if (minutes < 24 * 60) return hours === 1 ? "in about 1 hour" : `in about ${String(hours)} hours`;
  const days = Math.round(minutes / (24 * 60));
  return days === 1 ? "in 1 day" : `in ${String(days)} days`;
}

/** "1 hr", "1 hr 30 min", "45 min". */
export function formatLiveClassDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${String(rest)} min`;
  return rest === 0 ? `${String(hours)} hr` : `${String(hours)} hr ${String(rest)} min`;
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

/**
 * The reminder to send now, if any. Each chosen reminder falls due at its time
 * before the start; once the class has started none is sent. When several are
 * due together (a class saved an hour before it starts), only the nearest is
 * sent and all are marked done, so nobody gets two at once.
 */
export function dueLiveClassReminder(args: {
  startsAt: Date;
  reminders: readonly LiveClassReminderKey[];
  sent: readonly string[];
  now: Date;
}): { send: LiveClassReminderKey | null; markSent: LiveClassReminderKey[] } {
  const start = args.startsAt.getTime();
  const now = args.now.getTime();
  if (now >= start) return { send: null, markSent: [] };
  const due = LIVE_CLASS_REMINDERS.filter(
    (reminder) =>
      args.reminders.includes(reminder.key) &&
      !args.sent.includes(reminder.key) &&
      now >= start - reminder.minutesBefore * 60_000,
  );
  if (due.length === 0) return { send: null, markSent: [] };
  const nearest = due.reduce((best, reminder) =>
    reminder.minutesBefore < best.minutesBefore ? reminder : best,
  );
  return { send: nearest.key, markSent: due.map((reminder) => reminder.key) };
}

// ---------------------------------------------------------------------------
// Calendars
// ---------------------------------------------------------------------------

export type LiveClassCalendarEvent = {
  /** Stable across downloads, so a calendar updates the event instead of adding another. */
  uid: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  /** Plain text. */
  description: string;
  /** The meeting link, or the lesson page when there's no link yet. */
  location: string;
  /** The lesson page. */
  url: string | null;
};

function icsStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

function icsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** RFC 5545 folds lines over 75 octets; 70 characters keeps multi-byte text safe. */
function icsFold(line: string): string {
  const chunks: string[] = [];
  let rest = line;
  while (rest.length > 70) {
    chunks.push(rest.slice(0, 70));
    rest = rest.slice(70);
  }
  chunks.push(rest);
  return chunks.join("\r\n ");
}

/** An .ics file with the class, for Apple Calendar, Outlook and the rest. */
export function buildLiveClassIcs(event: LiveClassCalendarEvent, now: Date = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Atlas LMS//Live class//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${icsText(event.uid)}`,
    `DTSTAMP:${icsStamp(now)}`,
    `DTSTART:${icsStamp(event.startsAt)}`,
    `DTEND:${icsStamp(event.endsAt)}`,
    `SUMMARY:${icsText(event.title)}`,
    `DESCRIPTION:${icsText(event.description)}`,
    `LOCATION:${icsText(event.location)}`,
    ...(event.url ? [`URL:${icsText(event.url)}`] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(event.title)}`,
    "TRIGGER:-PT15M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(icsFold).join("\r\n")}\r\n`;
}

/** Opens Google Calendar with the class filled in. */
export function googleCalendarUrl(event: LiveClassCalendarEvent): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${icsStamp(event.startsAt)}/${icsStamp(event.endsAt)}`,
    details: event.description,
    location: event.location,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Opens Outlook on the web with the class filled in. */
export function outlookCalendarUrl(event: LiveClassCalendarEvent): string {
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: event.title,
    startdt: event.startsAt.toISOString(),
    enddt: event.endsAt.toISOString(),
    body: event.description,
    location: event.location,
  });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
}
