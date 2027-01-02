import Link from "next/link";
import { MessageCircle } from "lucide-react";
import type { PublicCourseDetail as PublicCourseDetailData } from "@atlas/contracts/courses/public-courses.schemas";
import { CoverArt } from "../../../courses/course-card";
import { OriginalPrice } from "../../../courses/OriginalPrice";
import { instructorsLabel, promoVideoEmbedUrl } from "../../../courses/course-page-model";
import { ArticleMarkdown } from "../../../lessons/article-markdown";
import { formatLessonDuration, lessonTypeLabel } from "../../../lessons/course-outline-model";
import {
  publicCatalogHref,
  publicCoursePrice,
  publicPlanName,
  publicSigninHref,
  publicSignupHref,
  type PublicPlan,
} from "./public-catalog-model";

type PublicCourseDetailProps = {
  course: PublicCourseDetailData;
  plan: PublicPlan | null;
  /** The academy's WhatsApp chat link for this course, or null when it's off. */
  whatsappHref?: string | null;
};

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function SectionTitle({ id, children }: { id: string; children: string }) {
  return (
    <h2 id={id} className="m-0 mb-5 text-[22px] font-extrabold text-[var(--fba-tx)]">
      {children}
    </h2>
  );
}

/**
 * A course's page for visitors who aren't signed in (QA review 1 M3, D7):
 * what it covers, lesson by lesson, and what it costs, with sign-up leading
 * back here to enrol. Lessons open only for members, except the ones the
 * academy marked "Free preview", which link to a page anyone can read.
 */
export function PublicCourseDetail({ course, plan, whatsappHref = null }: PublicCourseDetailProps) {
  const price = publicCoursePrice(course);
  const embedUrl = promoVideoEmbedUrl(course.promoVideoUrl);
  const taughtBy = instructorsLabel(course.instructors.map((instructor) => instructor.name));
  const totalSeconds = course.modules
    .flatMap((module) => module.lessons)
    .reduce((sum, lesson) => sum + (lesson.durationSeconds ?? 0), 0);
  const facts = [
    course.modules.length > 0 ? plural(course.modules.length, "chapter", "chapters") : null,
    course.totalLessons > 0 ? plural(course.totalLessons, "lesson", "lessons") : null,
    formatLessonDuration(totalSeconds > 0 ? totalSeconds : null),
    course.level ? course.level.charAt(0).toUpperCase() + course.level.slice(1) : null,
    course.studentCount > 0 ? plural(course.studentCount, "learner", "learners") : null,
  ].filter((fact): fact is string => fact !== null);
  const description = course.description?.trim() ?? "";
  const summary = course.shortDescription?.trim() || null;

  return (
    <div className="px-7 pb-24 pt-10 max-[768px]:px-4">
      <div className="mx-auto max-w-[1100px]">
        <Link
          href={publicCatalogHref(plan)}
          className="mb-8 inline-block text-[13px] font-semibold text-[var(--fba-ind-tx)] no-underline hover:underline"
        >
          ← All courses
        </Link>

        {/* Title, then the price card, then the rest: on a phone the card
            comes straight after the title; on wide screens it sits beside both. */}
        <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-x-10 max-[960px]:grid-cols-1 max-[960px]:gap-y-10">
          <div className="col-start-1 row-start-1 min-w-0">
            {course.category ? (
              <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.15em] text-[var(--fba-ind-tx)]">
                {course.category}
              </div>
            ) : null}
            <h1 className="m-0 text-[38px] font-extrabold leading-[1.12] text-balance text-[var(--fba-tx)] max-[768px]:text-[28px]">
              {course.title}
            </h1>
            {summary ? (
              <p className="m-0 mt-4 max-w-[640px] text-base leading-[1.7] text-[var(--fba-tx2)]">
                {summary}
              </p>
            ) : null}
            {taughtBy ? (
              <p className="m-0 mt-4 text-sm font-semibold text-[var(--fba-tx)]">{taughtBy}</p>
            ) : null}
            {facts.length > 0 ? (
              <p className="m-0 mt-2 text-[13px] text-[var(--fba-tx3)]">{facts.join(" · ")}</p>
            ) : null}
          </div>

          <div className="col-start-1 row-start-2 min-w-0 max-[960px]:row-start-3">
            {course.outcomes.length > 0 ? (
              <section aria-labelledby="outcomes-title" className="mt-12">
                <SectionTitle id="outcomes-title">What you’ll learn</SectionTitle>
                <ul className="m-0 grid list-none grid-cols-2 gap-x-6 gap-y-3 p-0 max-[620px]:grid-cols-1">
                  {course.outcomes.map((outcome) => (
                    <li key={outcome} className="flex gap-2.5 text-sm leading-[1.55]">
                      <span aria-hidden="true" className="font-bold text-[var(--fba-grn-tx)]">
                        ✓
                      </span>
                      <span className="text-[var(--fba-tx2)]">{outcome}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {course.modules.length > 0 ? (
              <section aria-labelledby="outline-title" className="mt-12">
                <SectionTitle id="outline-title">Course outline</SectionTitle>
                <ol className="m-0 flex list-none flex-col gap-4 p-0">
                  {course.modules.map((module, moduleIndex) => (
                    <li
                      key={module.id}
                      className="overflow-hidden rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)]"
                    >
                      <div className="flex items-baseline justify-between gap-4 border-b border-[var(--fba-bdr)] px-5 py-4">
                        <h3 className="m-0 text-[15px] font-bold text-[var(--fba-tx)]">
                          <span className="text-[var(--fba-tx3)]">
                            Chapter {String(moduleIndex + 1)}:{" "}
                          </span>
                          {module.title}
                        </h3>
                        <span className="shrink-0 text-xs text-[var(--fba-tx3)]">
                          {plural(module.lessons.length, "lesson", "lessons")}
                        </span>
                      </div>
                      {module.lessons.length > 0 ? (
                        <ol className="m-0 list-none p-0">
                          {module.lessons.map((lesson) => {
                            const length = formatLessonDuration(lesson.durationSeconds);
                            return (
                              <li
                                key={lesson.id}
                                className="flex items-baseline gap-3 border-b border-[var(--fba-bdr)] px-5 py-3 text-sm last:border-b-0"
                              >
                                {lesson.isPreview ? (
                                  <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-1">
                                    <Link
                                      href={`/courses/${course.id}/lessons/${lesson.id}`}
                                      className="font-semibold text-[var(--fba-ind-tx)] no-underline hover:underline"
                                    >
                                      {lesson.title}
                                    </Link>
                                    <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-[var(--fba-grn-tx)] ring-1 ring-inset ring-[var(--fba-bdr)]">
                                      Free preview
                                    </span>
                                  </span>
                                ) : (
                                  <span className="min-w-0 flex-1 text-[var(--fba-tx2)]">
                                    {lesson.title}
                                  </span>
                                )}
                                <span className="shrink-0 text-xs text-[var(--fba-tx3)]">
                                  {lessonTypeLabel(lesson.lessonType)}
                                  {length ? ` · ${length}` : ""}
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            {description ? (
              <section aria-labelledby="about-title" className="mt-12">
                <SectionTitle id="about-title">About this course</SectionTitle>
                <div className="max-w-[680px] text-[15px] leading-[1.75] text-[var(--fba-tx2)]">
                  <ArticleMarkdown text={description} />
                </div>
              </section>
            ) : null}

            {course.faqs.length > 0 ? (
              <section aria-labelledby="faq-title" className="mt-12">
                <SectionTitle id="faq-title">Questions</SectionTitle>
                <div className="flex flex-col gap-3">
                  {course.faqs.map((faq) => (
                    <details
                      key={faq.question}
                      className="group rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] px-5 py-4"
                    >
                      <summary className="cursor-pointer list-none text-[15px] font-bold text-[var(--fba-tx)] marker:hidden">
                        <span className="flex items-center justify-between gap-4">
                          {faq.question}
                          <span
                            aria-hidden="true"
                            className="text-[var(--fba-tx3)] transition-transform group-open:rotate-45 motion-reduce:transition-none"
                          >
                            +
                          </span>
                        </span>
                      </summary>
                      <p className="m-0 mt-3 whitespace-pre-line text-sm leading-[1.7] text-[var(--fba-tx2)]">
                        {faq.answer}
                      </p>
                    </details>
                  ))}
                </div>
              </section>
            ) : null}
          </div>

          <aside
            aria-label="Enrol"
            className="sticky top-24 col-start-2 row-span-2 row-start-1 self-start overflow-hidden rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] max-[960px]:static max-[960px]:col-start-1 max-[960px]:row-span-1 max-[960px]:row-start-2"
          >
            {embedUrl ? (
              <iframe
                title={`${course.title}: course preview`}
                src={embedUrl}
                className="aspect-video w-full border-0"
                loading="lazy"
                allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <CoverArt
                coverKey={course.coverKey}
                category={course.category}
                title={course.title}
                className="aspect-video w-full"
              />
            )}
            <div className="p-6">
              <div className="flex items-baseline gap-2">
                {price.compareAt ? (
                  <OriginalPrice className="text-lg font-medium text-[var(--fba-tx3)]">
                    {price.compareAt}
                  </OriginalPrice>
                ) : null}
                <span
                  className={`text-[28px] font-extrabold ${price.free ? "text-[var(--fba-grn-tx)]" : "text-[var(--fba-tx)]"}`}
                >
                  {price.label}
                </span>
              </div>
              {plan ? (
                <p className="m-0 mt-1 text-xs text-[var(--fba-ind-tx)]">
                  {publicPlanName(plan)} plan
                </p>
              ) : null}
              <Link
                href={publicSignupHref(course.id, plan)}
                className="mt-5 block rounded-[9px] bg-[var(--fba-ind)] py-3.5 text-center text-sm font-bold text-white no-underline transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)]"
              >
                {price.free ? "Create a free account to start" : "Create an account to enrol"}
              </Link>
              <p className="m-0 mt-3 text-center text-[13px] text-[var(--fba-tx2)]">
                Already a member?{" "}
                <Link
                  href={publicSigninHref(course.id)}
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
              {price.free ? null : (
                <p className="m-0 mt-4 border-t border-[var(--fba-bdr)] pt-4 text-xs leading-[1.6] text-[var(--fba-tx3)]">
                  You pay on the next step, after your account is set up.
                </p>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
