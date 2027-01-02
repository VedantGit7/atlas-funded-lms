import Link from "next/link";
import type { PublicPreviewLesson } from "@atlas/contracts/lessons/public-lesson.schemas";
import { ArticleMarkdown } from "./article-markdown";
import { LessonBody } from "./lesson-body";

/**
 * A free preview lesson for a signed-in learner who hasn't joined the course
 * yet: the lesson as a visitor sees it, inside the learner app, with the way
 * to join. Progress isn't saved until they join.
 */
export function LessonPreviewForMember({ lesson }: { lesson: PublicPreviewLesson }) {
  const content = lesson.content;
  const coursePath = `/courses/${lesson.courseId}`;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
      <Link href={coursePath} className="text-sm font-medium text-primary hover:underline">
        ← {lesson.courseTitle}
      </Link>
      <header className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Free preview</p>
        <h1 className="text-2xl font-bold text-foreground">{lesson.title}</h1>
        {lesson.description ? (
          <p className="text-sm text-muted-foreground">{lesson.description}</p>
        ) : null}
      </header>

      {content?.kind === "quiz" ? (
        <div className="flex flex-col gap-6">
          <p
            role="status"
            className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground"
          >
            This lesson is a quiz. Join the course to take it.
          </p>
          {content.body ? <ArticleMarkdown text={content.body} /> : null}
        </div>
      ) : (
        <LessonBody
          title={lesson.title}
          content={content}
          videoProvider={lesson.videoProvider}
          videoUrl={lesson.videoUrl}
          preview
        />
      )}

      <section
        aria-labelledby="join-title"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5"
      >
        <div className="flex flex-col gap-1">
          <h2 id="join-title" className="text-base font-semibold text-foreground">
            Join the course to keep going
          </h2>
          <p className="text-sm text-muted-foreground">
            Your progress is saved once you&apos;ve joined.
          </p>
        </div>
        <Link
          href={coursePath}
          className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          See the course
        </Link>
      </section>
    </div>
  );
}
