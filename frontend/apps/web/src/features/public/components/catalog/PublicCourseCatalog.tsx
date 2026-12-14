import Link from "next/link";
import type { PublicCourseListResponse } from "@atlas/contracts/courses/public-courses.schemas";
import { CoverArt } from "../../../courses/course-card";
import { OriginalPrice } from "../../../courses/OriginalPrice";
import {
  publicCatalogHref,
  publicCourseFacts,
  publicCourseHref,
  publicCoursePrice,
  plainTextExcerpt,
  publicPlanName,
  type PublicPlan,
} from "./public-catalog-model";

type PublicCourse = PublicCourseListResponse["data"]["items"][number];

const SORT_OPTIONS = [
  { value: "updated_desc", label: "Newest" },
  { value: "title_asc", label: "Title A–Z" },
  { value: "title_desc", label: "Title Z–A" },
] as const;

type PublicCourseCatalogProps = {
  courses: PublicCourse[];
  nextCursor: string | null;
  /** Set when this page came from "More courses". */
  paged: boolean;
  plan: PublicPlan | null;
  q: string | null;
  sort: string | null;
};

function PlanBanner({ plan }: { plan: PublicPlan }) {
  return (
    <div
      role="status"
      className="mb-8 rounded-2xl border-[1.5px] border-[var(--fba-ind)] bg-[var(--fba-ind-l)] px-6 py-5"
    >
      <p className="m-0 text-sm font-bold text-[var(--fba-ind-tx)]">
        You picked the {publicPlanName(plan)} plan
      </p>
      <p className="m-0 mt-1 text-[13px] leading-[1.6] text-[var(--fba-tx2)]">
        Choose the course to start with. Each course shows its price, and you pay for it after you
        create your free account.
      </p>
    </div>
  );
}

function CourseCard({ course, plan }: { course: PublicCourse; plan: PublicPlan | null }) {
  const price = publicCoursePrice(course);
  const facts = publicCourseFacts(course);
  const excerpt = plainTextExcerpt(course.description);
  return (
    <li className="group flex">
      <Link
        href={publicCourseHref(course.id, plan)}
        className="flex w-full flex-col overflow-hidden rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] no-underline transition-[box-shadow,border-color,transform] hover:-translate-y-0.5 hover:border-[var(--fba-bdr2)] hover:shadow-[0_6px_24px_rgba(0,0,0,0.06)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      >
        <CoverArt
          coverKey={course.coverKey}
          category={course.category}
          title={course.title}
          className="aspect-[16/9] w-full"
        />
        <div className="flex flex-1 flex-col p-5">
          {course.category ? (
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--fba-ind-tx)]">
              {course.category}
            </div>
          ) : null}
          <h2 className="m-0 text-[17px] font-bold leading-[1.3] text-[var(--fba-tx)]">
            {course.title}
          </h2>
          {excerpt ? (
            <p className="m-0 mt-2 line-clamp-2 text-[13px] leading-[1.65] text-[var(--fba-tx2)]">
              {excerpt}
            </p>
          ) : null}
          {facts.length > 0 ? (
            <p className="m-0 mt-3 text-xs text-[var(--fba-tx3)]">{facts.join(" · ")}</p>
          ) : null}
          <div className="mt-auto flex items-baseline gap-2 pt-4">
            {price.compareAt ? (
              <OriginalPrice className="text-[15px] font-medium text-[var(--fba-tx3)]">
                {price.compareAt}
              </OriginalPrice>
            ) : null}
            <span
              className={`text-lg font-extrabold ${price.free ? "text-[var(--fba-grn-tx)]" : "text-[var(--fba-tx)]"}`}
            >
              {price.label}
            </span>
            <span className="ml-auto text-[13px] font-semibold text-[var(--fba-ind-tx)]">
              View course →
            </span>
          </div>
        </div>
      </Link>
    </li>
  );
}

/**
 * The course catalogue for visitors who aren't signed in (QA review 1 M3,
 * D7): every published course with its price, found by search, each opening
 * its public course page.
 */
export function PublicCourseCatalog({
  courses,
  nextCursor,
  paged,
  plan,
  q,
  sort,
}: PublicCourseCatalogProps) {
  const filtered = Boolean(q);
  return (
    <div className="px-7 pb-24 pt-16 max-[768px]:px-4 max-[768px]:pt-10">
      <div className="mx-auto max-w-[1100px]">
        <div className="mb-10">
          <div className="mb-3.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-[var(--fba-ind-tx)]">
            Courses
          </div>
          <h1 className="m-0 text-[40px] font-extrabold leading-[1.1] text-[var(--fba-tx)] max-[768px]:text-[30px]">
            Find your next course
          </h1>
          <p className="m-0 mt-3 max-w-[560px] text-base leading-[1.7] text-[var(--fba-tx2)]">
            See what each course covers, lesson by lesson, before you sign up.
          </p>
        </div>

        {plan ? <PlanBanner plan={plan} /> : null}

        <form
          action="/courses"
          method="get"
          role="search"
          className="mb-8 flex flex-wrap items-end gap-3"
        >
          {plan ? <input type="hidden" name="plan" value={plan} /> : null}
          <label className="flex min-w-[220px] flex-1 flex-col gap-1.5 text-xs font-semibold text-[var(--fba-tx2)]">
            Search courses
            <input
              type="search"
              name="q"
              defaultValue={q ?? ""}
              maxLength={200}
              placeholder="Risk management, price action…"
              className="h-11 rounded-[9px] border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] px-3.5 text-sm font-normal text-[var(--fba-tx)] outline-none focus-visible:border-[var(--fba-ind)] focus-visible:ring-2 focus-visible:ring-[var(--fba-ind-l)]"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--fba-tx2)]">
            Sort by
            <select
              name="sort"
              defaultValue={sort ?? "updated_desc"}
              className="h-11 rounded-[9px] border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] px-3 text-sm font-normal text-[var(--fba-tx)] outline-none focus-visible:border-[var(--fba-ind)]"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="h-11 rounded-[9px] bg-[var(--fba-ind)] px-5 text-[13px] font-bold text-white transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)]"
          >
            Search
          </button>
        </form>

        {courses.length === 0 ? (
          <div className="rounded-2xl border-[1.5px] border-dashed border-[var(--fba-bdr2)] px-6 py-14 text-center">
            <p className="m-0 text-base font-bold text-[var(--fba-tx)]">
              {filtered ? `No courses match “${q ?? ""}”` : "No courses are open yet"}
            </p>
            <p className="m-0 mt-2 text-sm text-[var(--fba-tx2)]">
              {filtered
                ? "Try a shorter word, or see every course."
                : "New courses appear here as soon as they’re published."}
            </p>
            {filtered ? (
              <Link
                href={publicCatalogHref(plan)}
                className="mt-5 inline-block text-[13px] font-semibold text-[var(--fba-ind-tx)]"
              >
                See every course
              </Link>
            ) : null}
          </div>
        ) : (
          <ul className="m-0 grid list-none grid-cols-3 gap-5 p-0 max-[960px]:grid-cols-2 max-[620px]:grid-cols-1">
            {courses.map((course) => (
              <CourseCard key={course.id} course={course} plan={plan} />
            ))}
          </ul>
        )}

        {nextCursor || paged ? (
          <nav aria-label="More courses" className="mt-10 flex flex-wrap justify-center gap-3">
            {paged ? (
              <Link
                href={publicCatalogHref(plan, { q, sort })}
                className="rounded-[9px] border-[1.5px] border-[var(--fba-bdr)] px-5 py-3 text-[13px] font-semibold text-[var(--fba-tx)] no-underline hover:border-[var(--fba-bdr2)]"
              >
                Back to the first page
              </Link>
            ) : null}
            {nextCursor ? (
              <Link
                href={publicCatalogHref(plan, { q, sort, cursor: nextCursor })}
                className="rounded-[9px] bg-[var(--fba-ind)] px-5 py-3 text-[13px] font-bold text-white no-underline hover:opacity-90"
              >
                More courses →
              </Link>
            ) : null}
          </nav>
        ) : null}
      </div>
    </div>
  );
}
