/**
 * How long a lesson's title can be. Shared by the API and Studio, so the
 * counter authors see and the limit the API enforces can't drift apart.
 */
export const LESSON_TITLE_MAX_LENGTH = 1000;

/** Where an email subject or a notice quotes a title, it's cut to this. */
const SHORT_LESSON_TITLE_LENGTH = 120;

/** A lesson title short enough for an email subject or a notice. */
export function shortLessonTitle(title: string): string {
  const characters = Array.from(title);
  if (characters.length <= SHORT_LESSON_TITLE_LENGTH) return title;
  return `${characters
    .slice(0, SHORT_LESSON_TITLE_LENGTH - 1)
    .join("")
    .trimEnd()}…`;
}
