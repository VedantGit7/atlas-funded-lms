import { describe, expect, it } from "vitest";
import {
  buildLiveClassIcs,
  describeTimeUntil,
  detectMeetingProvider,
  dueLiveClassReminder,
  googleCalendarUrl,
  liveClassPhase,
  liveClassProblem,
  normalizeLiveClass,
  outlookCalendarUrl,
  readStoredLiveClass,
  utcToWallTime,
  wallTimeToUtc,
  type LiveClassInput,
} from "../../../backend/apps/api/src/server/lessons/live-class.contract";
import {
  buildLiveClassReminderEmail,
  buildLiveClassReminderNotice,
} from "../../../backend/apps/api/src/server/lessons/live-class-reminders";

/**
 * QA review 1 C24, M46; review 2 H18; S3.6: a live class has a date, time,
 * time zone and length; it can't be saved without a time; reminders go out
 * once each; learners can add it to their calendar.
 */

const input = (overrides: Partial<LiveClassInput> = {}): LiveClassInput => ({
  date: "2026-12-10",
  time: "18:30",
  timeZone: "Asia/Kolkata",
  durationMinutes: 90,
  meetingUrl: "https://us02web.zoom.us/j/123",
  recordingUrl: null,
  instructions: "  Bring a chart  ",
  reminders: ["1h", "1d"],
  ...overrides,
});

describe("a live class's time", () => {
  it("turns a date and time in a time zone into one exact moment", () => {
    expect(wallTimeToUtc("2026-12-10", "18:30", "Asia/Kolkata")?.toISOString()).toBe(
      "2026-12-10T13:00:00.000Z",
    );
    // New York in winter (UTC-5) and summer (UTC-4).
    expect(wallTimeToUtc("2026-01-15", "09:00", "America/New_York")?.toISOString()).toBe(
      "2026-01-15T14:00:00.000Z",
    );
    expect(wallTimeToUtc("2026-07-15", "09:00", "America/New_York")?.toISOString()).toBe(
      "2026-07-15T13:00:00.000Z",
    );
    expect(utcToWallTime(new Date("2026-12-10T13:00:00Z"), "Asia/Kolkata")).toEqual({
      date: "2026-12-10",
      time: "18:30",
    });
  });

  it("refuses days that don't exist and unknown zones", () => {
    expect(wallTimeToUtc("2026-02-30", "10:00", "UTC")).toBeNull();
    expect(wallTimeToUtc("2026-12-10", "25:00", "UTC")).toBeNull();
    expect(wallTimeToUtc("2026-12-10", "10:00", "Mars/Olympus")).toBeNull();
  });
});

describe("saving a live class", () => {
  it("can't be saved without a date or time (review 2 H18)", () => {
    expect(liveClassProblem(input({ date: "" }))).toBe("Choose the date of the class.");
    expect(liveClassProblem(input({ time: "" }))).toBe("Choose the time the class starts.");
    expect(liveClassProblem(input({ timeZone: "Nowhere/City" }))).toBe(
      "Choose the class's time zone.",
    );
    expect(liveClassProblem(input({ date: "2026-02-31" }))).toMatch(/isn't a real day/);
  });

  it("checks the length and the links", () => {
    expect(liveClassProblem(input({ durationMinutes: 5 }))).toBe(
      "A class can last from 15 minutes to 8 hours.",
    );
    expect(liveClassProblem(input({ meetingUrl: "zoom.us/j/1" }))).toMatch(/https:\/\//);
    expect(liveClassProblem(input({ meetingUrl: "http://zoom.us/j/1" }))).toMatch(/https:\/\//);
    expect(liveClassProblem(input({ recordingUrl: "javascript:alert(1)" }))).toMatch(
      /recording link/,
    );
    expect(liveClassProblem(input({ reminders: ["1h", "1h"] }))).toBe("Choose each reminder once.");
    // The link can come later.
    expect(liveClassProblem(input({ meetingUrl: null }))).toBeNull();
  });

  it("stores the exact start, the zone, the platform and tidy text", () => {
    const saved = normalizeLiveClass(input());
    expect(saved).toEqual({
      ok: true,
      live: {
        startsAt: "2026-12-10T13:00:00.000Z",
        timeZone: "Asia/Kolkata",
        durationMinutes: 90,
        meetingUrl: "https://us02web.zoom.us/j/123",
        provider: "zoom",
        recordingUrl: null,
        instructions: "Bring a chart",
        reminders: ["1d", "1h"],
      },
    });
  });

  it("recognises the meeting service from the link", () => {
    expect(detectMeetingProvider("https://meet.google.com/abc-defg-hij")).toBe("meet");
    expect(detectMeetingProvider("https://teams.microsoft.com/l/meetup-join/x")).toBe("teams");
    expect(detectMeetingProvider("https://acme.webex.com/meet/x")).toBe("webex");
    expect(detectMeetingProvider("https://zoom.us.evil.test/j/1")).toBe("custom");
    expect(detectMeetingProvider("not a link")).toBe("custom");
  });

  it("reads classes saved before S3.6 in the academy's zone", () => {
    expect(
      readStoredLiveClass(
        { provider: "teams", meetingUrl: "https://zoom.us/j/1", scheduledAt: "2026-12-30T18:00" },
        "Asia/Kolkata",
      ),
    ).toMatchObject({
      startsAt: "2026-12-30T12:30:00.000Z",
      timeZone: "Asia/Kolkata",
      durationMinutes: 60,
      // The platform comes from the link now, not a separate choice.
      provider: "zoom",
      reminders: ["1d", "1h"],
    });
    expect(readStoredLiveClass({ scheduledAt: "2026-12-30T18:00:00Z" })?.startsAt).toBe(
      "2026-12-30T18:00:00.000Z",
    );
    expect(readStoredLiveClass({})?.startsAt).toBeNull();
    expect(readStoredLiveClass("nope")).toBeNull();
  });
});

describe("where a class stands", () => {
  const live = { startsAt: "2026-12-10T13:00:00.000Z", durationMinutes: 60 };
  const at = (minutesFromStart: number) => Date.parse(live.startsAt) + minutesFromStart * 60_000;

  it("goes upcoming, open, live, ended", () => {
    expect(liveClassPhase(live, at(-16))).toBe("upcoming");
    expect(liveClassPhase(live, at(-15))).toBe("open");
    expect(liveClassPhase(live, at(0))).toBe("live");
    expect(liveClassPhase(live, at(59))).toBe("live");
    expect(liveClassPhase(live, at(60))).toBe("ended");
    expect(liveClassPhase({ startsAt: null, durationMinutes: 60 }, at(0))).toBe("unscheduled");
  });

  it("says how long until it starts", () => {
    expect(describeTimeUntil(1)).toBe("in 1 minute");
    expect(describeTimeUntil(15)).toBe("in 15 minutes");
    expect(describeTimeUntil(60)).toBe("in about 1 hour");
    expect(describeTimeUntil(150)).toBe("in about 3 hours");
    expect(describeTimeUntil(24 * 60)).toBe("in 1 day");
    expect(describeTimeUntil(3 * 24 * 60)).toBe("in 3 days");
  });
});

describe("reminders", () => {
  const startsAt = new Date("2026-12-10T13:00:00Z");
  const minutesBefore = (minutes: number) => new Date(startsAt.getTime() - minutes * 60_000);

  it("sends each chosen reminder once, when it falls due", () => {
    const reminders = ["1d", "1h"] as const;
    expect(
      dueLiveClassReminder({ startsAt, reminders, sent: [], now: minutesBefore(25 * 60) }),
    ).toEqual({ send: null, markSent: [] });
    expect(
      dueLiveClassReminder({ startsAt, reminders, sent: [], now: minutesBefore(23 * 60) }),
    ).toEqual({ send: "1d", markSent: ["1d"] });
    expect(
      dueLiveClassReminder({ startsAt, reminders, sent: ["1d"], now: minutesBefore(30) }),
    ).toEqual({ send: "1h", markSent: ["1h"] });
    expect(
      dueLiveClassReminder({ startsAt, reminders, sent: ["1d", "1h"], now: minutesBefore(5) }),
    ).toEqual({ send: null, markSent: [] });
  });

  it("sends only the nearest when several fall due together, and none once it has started", () => {
    expect(
      dueLiveClassReminder({
        startsAt,
        reminders: ["1d", "1h", "15m"],
        sent: [],
        now: minutesBefore(10),
      }),
    ).toEqual({ send: "15m", markSent: ["1d", "1h", "15m"] });
    expect(dueLiveClassReminder({ startsAt, reminders: ["15m"], sent: [], now: startsAt })).toEqual(
      { send: null, markSent: [] },
    );
  });

  it("writes the notice and the email with the class's time and zone", () => {
    const live = normalizeLiveClass(input());
    if (!live.ok) throw new Error(live.message);
    const now = new Date("2026-12-10T12:00:00Z");
    const notice = buildLiveClassReminderNotice({
      lessonTitle: "Risk live",
      courseTitle: "Futures 101",
      live: live.live,
      now,
    });
    expect(notice.title).toBe("Live class in about 1 hour: Risk live");
    // ICU versions differ on the comma after the weekday.
    expect(notice.body).toMatch(
      /^Futures 101: Risk live, Thursday,? 10 December 2026, 6:30 pm – 8:00 pm \(India Standard Time\)\. Open the lesson to join when it starts\.$/,
    );
    const email = buildLiveClassReminderEmail({
      academyName: "Test Academy",
      recipientName: "Asha <b>",
      lessonTitle: "Risk live",
      courseTitle: "Futures 101",
      live: live.live,
      lessonUrl: "https://academy.example.test/courses/c/lessons/l",
      now,
    });
    expect(email.subject).toBe("Live class in about 1 hour: Risk live");
    expect(email.html).toContain("Hi Asha &lt;b&gt;,");
    expect(email.html).toContain("Open the class");
    expect(email.html).toContain("https://academy.example.test/courses/c/lessons/l");
    expect(email.html).toContain("https://us02web.zoom.us/j/123");
    expect(email.html).toContain("Zoom");
    expect(email.html).toContain("Bring a chart");
  });
});

describe("adding a class to a calendar", () => {
  const event = {
    uid: "lesson-1@live-class",
    title: "Risk live; Q&A, part 1",
    startsAt: new Date("2026-12-10T13:00:00Z"),
    endsAt: new Date("2026-12-10T14:30:00Z"),
    description: "Bring a chart\nJoin: https://zoom.us/j/1",
    location: "https://zoom.us/j/1",
    url: "https://academy.example.test/courses/c/lessons/l",
  };

  it("builds an .ics file calendars accept", () => {
    const ics = buildLiveClassIcs(event, new Date("2026-12-01T00:00:00Z"));
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20261210T130000Z\r\n");
    expect(ics).toContain("DTEND:20261210T143000Z\r\n");
    expect(ics).toContain("DTSTAMP:20261201T000000Z\r\n");
    expect(ics).toContain("SUMMARY:Risk live\\; Q&A\\, part 1\r\n");
    expect(ics).toContain("Bring a chart\\nJoin");
    expect(ics).toContain("TRIGGER:-PT15M");
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    for (const line of ics.split("\r\n")) expect(line.length).toBeLessThanOrEqual(75);
  });

  it("links to Google Calendar and Outlook with the class filled in", () => {
    const google = new URL(googleCalendarUrl(event));
    expect(google.hostname).toBe("calendar.google.com");
    expect(google.searchParams.get("dates")).toBe("20261210T130000Z/20261210T143000Z");
    expect(google.searchParams.get("text")).toBe(event.title);
    const outlook = new URL(outlookCalendarUrl(event));
    expect(outlook.hostname).toBe("outlook.live.com");
    expect(outlook.searchParams.get("startdt")).toBe("2026-12-10T13:00:00.000Z");
    expect(outlook.searchParams.get("location")).toBe("https://zoom.us/j/1");
  });
});
