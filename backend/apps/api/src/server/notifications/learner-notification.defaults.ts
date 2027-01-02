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
  "learning.reward_coupon": {
    name: "Reward code",
    description:
      "Sent when an automation gives a learner a discount code of their own, for example for passing a test.",
    title: "A reward for you: {{discount}}",
    subject: "Your reward code: {{discount}}",
    body: "Well done. Use the code {{couponCode}} at checkout for {{discount}}. It works once, only on your account, until {{expiresOn}}.",
    buttonLabel: "Browse courses",
    examplePath: "/courses",
    variables: [
      { key: "couponCode", sample: "REWARD-7KQ2XM9P", description: "The learner's own code." },
      { key: "discount", sample: "20% off", description: "What the code takes off the price." },
      { key: "expiresOn", sample: "14 Feb 2027", description: "The last day the code works." },
    ],
  },
  "learning.batch_seat": {
    name: "Batch seat",
    description:
      "Sent when staff approve or decline a learner's request for a seat in a batch, from the course page or an application form.",
    title: "{{outcome}} in {{batchName}}",
    subject: "{{outcome}} in {{batchName}}",
    body: "{{message}}",
    buttonLabel: "Open the course",
    examplePath: "/courses/…",
    variables: [
      { key: "batchName", sample: "March 2027 batch", description: "The batch's name." },
      {
        key: "outcome",
        sample: "You have a seat",
        description: '"You have a seat" or "No seat this time".',
      },
      {
        key: "message",
        sample: "Your seat in March 2027 batch is confirmed. It starts on 3 March 2027.",
        description: "The decision in a sentence or two, with any note from staff.",
      },
    ],
  },
  "learning.result_reviewed": {
    name: "Result reviewed",
    description:
      "Sent when staff approve, decline or take down a result the learner shared for the results wall.",
    title: "Your result {{outcome}}",
    subject: "Your result {{outcome}}",
    body: "{{message}}",
    buttonLabel: "See your results",
    examplePath: "/my-results",
    variables: [
      {
        key: "headline",
        sample: "Passed my first challenge",
        description: "The result's headline.",
      },
      {
        key: "outcome",
        sample: "is on the results wall",
        description: '"is on the results wall" or "isn\'t on the results wall".',
      },
      {
        key: "message",
        sample: 'Your result "Passed my first challenge" is on the results wall.',
        description: "The decision in a sentence or two, with any note from staff.",
      },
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
