import { describe, expect, it } from "vitest";
import {
  IN_APP_ONLY_NOTIFICATION_CATEGORIES,
  LEARNING_NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_GROUPS,
  NOTIFICATION_CATEGORY_LABELS,
} from "../../../backend/packages/membership/src/notification-preferences.data";
import {
  LEARNER_NOTIFICATION_DEFAULTS,
  describeLessonTitles,
  describeScore,
} from "../../../backend/apps/api/src/server/notifications/learner-notification.defaults";
import {
  buildLearnerEmailHtml,
  uuidFromKey,
} from "../../../backend/apps/api/src/server/notifications/learner-notifications";
import { notificationSourceEventKeySchema } from "../../../backend/apps/api/src/server/notifications/notification.dto";
import {
  SYSTEM_EMAIL_CATALOG,
  renderSystemEmailText,
} from "../../../backend/apps/api/src/server/system-email/system-email.catalog";

/**
 * QA remediation S3.7 (review 2 Stage 3.6, H17, H32): the learner
 * notification set, its settings, and the emails the academy can edit.
 */

describe("learner notification settings (H32)", () => {
  it("lists courses and classes first, each with a plain label", () => {
    expect(Object.keys(NOTIFICATION_CATEGORY_GROUPS)).toEqual(["learning", "product", "security"]);
    expect(NOTIFICATION_CATEGORY_GROUPS.learning.title).toBe("Courses and classes");
    expect([...LEARNING_NOTIFICATION_CATEGORIES]).toEqual([
      "learning.enrolled",
      "learning.lesson_added",
      "live_class.reminder",
      "learning.work_graded",
      "learning.announcement",
      "learning.reward_coupon",
      "learning.batch_seat",
      "learning.result_reviewed",
    ]);
    for (const category of LEARNING_NOTIFICATION_CATEGORIES) {
      expect(NOTIFICATION_CATEGORY_LABELS[category]).toMatch(/^[A-Z]/);
    }
  });

  it("never emails announcements", () => {
    expect(IN_APP_ONLY_NOTIFICATION_CATEGORIES).toEqual(["learning.announcement"]);
  });
});

describe("learner emails in System emails", () => {
  it("adds enrolment, new lessons and marked work, under Courses and learning", () => {
    const learning = SYSTEM_EMAIL_CATALOG.filter((entry) => entry.category === "learning");
    expect(learning.map((entry) => entry.key)).toEqual([
      "learning.enrolled",
      "learning.lesson_added",
      "learning.work_graded",
      "learning.reward_coupon",
      "learning.batch_seat",
      "learning.result_reviewed",
    ]);
    for (const entry of learning) {
      expect(notificationSourceEventKeySchema.safeParse(entry.key).success).toBe(true);
      // Every {{name}} in the words is a variable the preview can fill.
      const names = [
        ...`${entry.defaultSubject} ${entry.defaultBody}`.matchAll(/\{\{(\w+)\}\}/g),
      ].map((match) => match[1]);
      for (const name of names) {
        expect(entry.variables.map((variable) => variable.key)).toContain(name);
      }
    }
  });

  it("fills the words", () => {
    const defaults = LEARNER_NOTIFICATION_DEFAULTS["learning.lesson_added"];
    expect(
      renderSystemEmailText(defaults.subject, {
        courseTitle: "Futures 101",
        lessonTitles: describeLessonTitles(["Position sizing", "Stops", "Exits"]),
      }),
    ).toBe("New in Futures 101: Position sizing, Stops and 1 more");
    expect(describeLessonTitles(["Position sizing"])).toBe("Position sizing");
    expect(describeLessonTitles(["A", "B"])).toBe("A and B");
    expect(describeLessonTitles([])).toBe("");
    // A very long title is cut: this goes in an email subject.
    expect(describeLessonTitles(["x".repeat(1000)])).toBe(`${"x".repeat(119)}…`);
    expect(describeScore(79.6)).toBe("80%");
  });

  it("builds the email in the academy's name, escaping what's filled in", () => {
    const html = buildLearnerEmailHtml({
      academyName: "Test Academy",
      title: "You're enrolled in <Futures>",
      body: "Line one.\n\nLine two & more.",
      buttonLabel: "Start the course",
      buttonUrl: "https://academy.example.test/courses/c",
    });
    expect(html).toContain("Test Academy");
    expect(html).toContain("You&#39;re enrolled in &lt;Futures&gt;");
    expect(html).toContain("Line two &amp; more.");
    expect(html.match(/<p /g)).toHaveLength(2);
    expect(html).toContain('href="https://academy.example.test/courses/c"');
    expect(
      buildLearnerEmailHtml({
        academyName: null,
        title: "T",
        body: "B",
        buttonLabel: "Go",
        buttonUrl: null,
      }),
    ).not.toContain("<a ");
  });

  it("gives each notice a stable id", () => {
    const id = uuidFromKey("learning.enrolled:e1:m1");
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuidFromKey("learning.enrolled:e1:m1")).toBe(id);
    expect(uuidFromKey("learning.enrolled:e1:m2")).not.toBe(id);
  });
});
