import { shortLessonTitle } from "../lessons/lesson-title.contract";
import type { LearnerEmailNotificationKey } from "./notification.events";

/**
 * The words of each learner notification (S3.7), before the academy edits
 * them in System emails. `{{name}}` is filled in when it's sent; the subject
 * and body can be changed, the title (the inbox heading) and button can't.
 */
export type LearnerNotificationDefaults = {
  name: string;
  description: string;
  title: string;
  subject: string;
  body: string;
  buttonLabel: string;
  /** Shown in the System emails preview; the real link depends on the course. */
  examplePath: string;
  variables: ReadonlyArray<{ key: string; sample: string; description: string }>;
};

const courseTitle = {
  key: "courseTitle",
  sample: "Futures Trading Foundations",
  description: "The course's title.",
};

export const LEARNER_NOTIFICATION_DEFAULTS: Record<
  LearnerEmailNotificationKey,
  LearnerNotificationDefaults
> = {
  "learning.enrolled": {
    name: "Course enrolment",
    description:
      "Sent when a learner is enrolled in a course: by you, by a purchase, or when they enrol themselves.",
    title: "You're enrolled in {{courseTitle}}",
    subject: "You're enrolled in {{courseTitle}}",
    body: "You now have access to {{courseTitle}}. Open it to start learning.",
    buttonLabel: "Start the course",
    examplePath: "/courses/…",
    variables: [courseTitle],
  },
  "learning.lesson_added": {
    name: "New lessons",
    description: "Sent to a course's learners when new lessons go live in it.",
    title: "New in {{courseTitle}}",
    subject: "New in {{courseTitle}}: {{lessonTitles}}",
    body: "Added to {{courseTitle}}: {{lessonTitles}}.",
    buttonLabel: "Open the lesson",
    examplePath: "/courses/…/lessons/…",
    variables: [
      courseTitle,
      {
        key: "lessonTitles",
        sample: "Position sizing, Stop placement and 1 more",
        description: "The new lessons' titles (the first two, then how many more).",
      },
    ],
  },
  "learning.work_graded": {
    name: "Work marked",
    description: "Sent when a grader finishes marking a learner's quiz or assignment.",
    title: "Your {{assessmentTitle}} has been marked",
    subject: "Your {{assessmentTitle}} has been marked",
    body: "You scored {{score}}. Open it to see your marks and any feedback.",
    buttonLabel: "See your result",
    examplePath: "/attempts/…/result",
    variables: [
      {
        key: "assessmentTitle",
        sample: "Risk management quiz",
        description: "The quiz or assignment's title.",
      },
      { key: "score", sample: "80%", description: "The learner's score for the whole attempt." },
    ],
  },
};

/** "Position sizing", "Position sizing and Stops", "Position sizing, Stops and 2 more". */
export function describeLessonTitles(titles: readonly string[]): string {
  const [first, second] = titles.map(shortLessonTitle);
  if (!first) return "";
  if (!second) return first;
  if (titles.length === 2) return `${first} and ${second}`;
  return `${first}, ${second} and ${String(titles.length - 2)} more`;
}

/** "80%", rounded to a whole number, as the result page shows it. */
export function describeScore(scorePercent: number): string {
  return `${String(Math.round(scorePercent))}%`;
}
