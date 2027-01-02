import Link from "next/link";
import { MessageCircle } from "lucide-react";
import type { PublicCourseDetail } from "@atlas/contracts/courses/public-courses.schemas";
import type { PublicPreviewLesson as PublicPreviewLessonData } from "@atlas/contracts/lessons/public-lesson.schemas";
import { ArticleMarkdown } from "../../../lessons/article-markdown";
import { LessonBody } from "../../../lessons/lesson-body";
import { formatLessonDuration, lessonTypeLabel } from "../../../lessons/course-outline-model";
import { ShareLessonLinks } from "./ShareLessonLinks";
import {
  publicCoursePrice,
  publicLessonSigninHref,
  publicLessonSignupHref,
  type PublicPlan,
} from "./public-catalog-model";

type PublicPreviewLessonProps = {
  lesson: PublicPreviewLessonData;
  course: PublicCourseDetail | null;
  plan: PublicPlan | null;
  /** This page's full address, for the share links. */
  shareUrl: string;
  /** The academy's WhatsApp chat link for this course, or null when it's off. */
  whatsappHref?: string | null;
};

const linkClassName =
  "text-[13px] font-semibold text-[var(--fba-ind-tx)] no-underline hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)]";

/** What the lesson shows. A quiz is for members: the visitor reads that it's there. */
function PreviewContent({ lesson }: { lesson: PublicPreviewLessonData }) {
  const content = lesson.content;
  if (content?.kind === "quiz") {
    return (
      <div className="flex flex-col gap-6">
        <p
          role="status"
          className="m-0 rounded-2xl border-[1.5px] border-dashed border-[var(--fba-bdr2)] px-5 py-4 text-sm leading-[1.6] text-[var(--fba-tx2)]"
        >
          This lesson is a quiz. Create a free account to take it and see your score.
        </p>
        {content.body ? <ArticleMarkdown text={content.body} /> : null}
      </div>
    );
  }
  if (!content) {
    return (
      <p
        role="status"
        className="m-0 rounded-2xl border-[1.5px] border-dashed border-[var(--fba-bdr2)] px-5 py-4 text-sm text-[var(--fba-tx2)]"
      >
        This lesson opens once you join the course.
      </p>
    );
  }
  return (
    <LessonBody
      title={lesson.title}
      content={content}
      videoProvider={lesson.videoProvider}
      videoUrl={lesson.videoUrl}
      preview
    />
  );
}

/**
 * A free preview lesson for visitors (the academy ticked "Free preview" in
 * Studio): the lesson itself, then what joining adds, with sign-up coming
 * back to this lesson.
 */
export function PublicPreviewLesson({
  lesson,
  course,
  plan,
  shareUrl,
  whatsappHref = null,
}: PublicPreviewLessonProps) {
  const price = course ? publicCoursePrice(course) : null;
  const facts = [lessonTypeLabel(lesson.lessonType), formatLessonDuration(lesson.durationSeconds)]
    .filter((fact): fact is string => Boolean(fact))
    .join(" · ");
  const coursePath = `/courses/${lesson.courseId}`;
  const otherLessons = Math.max(lesson.totalLessons - 1, 0);
  const unlocks = [
    otherLessons > 0
      ? `The other ${String(otherLessons)} ${otherLessons === 1 ? "lesson" : "lessons"} in ${lesson.courseTitle}`
      : null,
    "Your progress saved as you go",
    "Quizzes with your score and what to review",
    "A certificate when you finish, if the course gives one",
  ].filter((item): item is string => item !== null);

  return (
    <div className="px-7 pb-24 pt-10 max-[768px]:px-4">
      <div className="mx-auto max-w-[1100px]">
        <Link href={coursePath} className={`${linkClassName} mb-8 inline-block`}>
          ← {lesson.courseTitle}
        </Link>

        <div className="grid grid-cols-[minmax(0,1fr)_320px] gap-x-10 gap-y-10 max-[960px]:grid-cols-1">
          <article className="min-w-0">
            <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.15em] text-[var(--fba-grn-tx)]">
              Free preview
            </div>
            <h1 className="m-0 text-[34px] font-extrabold leading-[1.15] text-balance text-[var(--fba-tx)] max-[768px]:text-[26px]">
              {lesson.title}
            </h1>
            {lesson.description ? (
              <p className="m-0 mt-4 max-w-[65ch] text-base leading-[1.7] text-[var(--fba-tx2)]">
                {lesson.description}
              </p>
            ) : null}
            {facts ? <p className="m-0 mt-2 text-[13px] text-[var(--fba-tx3)]">{facts}</p> : null}

            <div className="mt-8 text-[15px] leading-[1.75] text-[var(--fba-tx2)]">
              <PreviewContent lesson={lesson} />
            </div>

            <ShareLessonLinks url={shareUrl} title={lesson.title} />

            {lesson.previousPreviewLessonId || lesson.nextPreviewLessonId ? (
              <nav
                aria-label="Other free lessons"
                className="mt-12 flex flex-wrap justify-between gap-4 border-t border-[var(--fba-bdr)] pt-6"
              >
                {lesson.previousPreviewLessonId ? (
                  <Link
                    href={`${coursePath}/lessons/${lesson.previousPreviewLessonId}`}
                    className={linkClassName}
                  >
                    ← Previous free lesson
                  </Link>
                ) : (
                  <span />
                )}
                {lesson.nextPreviewLessonId ? (
                  <Link
                    href={`${coursePath}/lessons/${lesson.nextPreviewLessonId}`}
                    className={linkClassName}
                  >
                    Next free lesson →
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </article>

          <aside
            aria-labelledby="unlock-title"
            className="sticky top-24 self-start rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] p-6 max-[960px]:static"
          >
            <h2 id="unlock-title" className="m-0 text-[17px] font-extrabold text-[var(--fba-tx)]">
              Keep going with an account
            </h2>
            <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
              {unlocks.map((item) => (
                <li key={item} className="flex gap-2.5 text-sm leading-[1.55]">
                  <span aria-hidden="true" className="font-bold text-[var(--fba-grn-tx)]">
                    ✓
                  </span>
                  <span className="text-[var(--fba-tx2)]">{item}</span>
                </li>
              ))}
            </ul>
            <Link
              href={publicLessonSignupHref(lesson.courseId, lesson.id, plan)}
              className="mt-6 block rounded-[9px] bg-[var(--fba-ind)] py-3.5 text-center text-sm font-bold text-white no-underline transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)] motion-reduce:transition-none"
            >
              {price && !price.free ? "Create an account to enrol" : "Create a free account"}
            </Link>
            <p className="m-0 mt-3 text-center text-[13px] text-[var(--fba-tx2)]">
              Already a member?{" "}
              <Link
                href={publicLessonSigninHref(lesson.courseId, lesson.id)}
                className="font-semibold text-[var(--fba-ind-tx)]"
              >
                Sign in
              </Link>
            </p>
            {whatsappHref ? (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 flex items-center justify-center gap-2 rounded-[9px] border-[1.5px] border-[var(--fba-bdr)] py-3 text-sm font-semibold text-[var(--fba-tx)] no-underline transition-[background-color,transform] hover:bg-[var(--fba-bg2)] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)] motion-reduce:transition-none"
              >
                <MessageCircle className="h-4 w-4 text-[var(--fba-grn-tx)]" aria-hidden="true" />
                Questions? Chat on WhatsApp
              </a>
            ) : null}
            {price && !price.free ? (
              <p className="m-0 mt-4 border-t border-[var(--fba-bdr)] pt-4 text-xs leading-[1.6] text-[var(--fba-tx3)]">
                The full course is {price.label}. You pay after your account is set up.
              </p>
            ) : null}
          </aside>
        </div>
      </div>
    </div>
  );
}
