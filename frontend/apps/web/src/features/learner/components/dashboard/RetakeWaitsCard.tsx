"use client";

import Link from "next/link";
import { Hourglass } from "lucide-react";
import type { MyRetakeWait } from "@atlas/contracts/attempts/retake-waits.schemas";
import { useRetakeWait } from "../../../assessments/lib/use-retake-wait";

function retakeHref(item: MyRetakeWait): string {
  return item.lesson
    ? `/courses/${item.lesson.courseId}/lessons/${item.lesson.lessonId}`
    : `/assessments/${item.assessmentId}`;
}

function RetakeWaitRow({ item }: { item: MyRetakeWait }) {
  const wait = useRetakeWait(item.nextAttemptAt);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
        {item.lesson ? (
          <p className="truncate text-xs text-muted-foreground">{item.lesson.courseTitle}</p>
        ) : null}
      </div>
      {wait ? (
        <p className="text-sm tabular-nums text-muted-foreground">Opens in {wait}</p>
      ) : (
        <Link
          href={retakeHref(item)}
          className="rounded text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Try again
        </Link>
      )}
    </li>
  );
}

/**
 * Quizzes and tests the learner must wait before retaking (competitor plan
 * #12). Each row counts down and turns into a "Try again" link when it opens.
 */
export function RetakeWaitsCard({ items }: { items: MyRetakeWait[] }) {
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="retake-waits-heading"
      className="rounded-2xl border border-border bg-card p-5 shadow-sm"
    >
      <div className="flex items-center gap-2">
        <Hourglass className="size-4 text-muted-foreground" aria-hidden />
        <h2 id="retake-waits-heading" className="text-base font-bold text-foreground">
          Next try
        </h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Use the wait to go over the lesson again.
      </p>
      <ul className="mt-4 divide-y divide-border">
        {items.map((item) => (
          <RetakeWaitRow key={item.assessmentId} item={item} />
        ))}
      </ul>
    </section>
  );
}
