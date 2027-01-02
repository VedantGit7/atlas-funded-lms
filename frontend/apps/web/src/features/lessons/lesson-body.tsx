"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ClipboardCheck, Download, ExternalLink, FileText, Music } from "lucide-react";
import type { z } from "zod";
import type { lessonPlayerContentSchema } from "@atlas/contracts/lessons/lesson-schemas";
import { ArticleMarkdown } from "./article-markdown";
import { ArticleReadingAids } from "./article-reading-aids";
import { LessonAssignmentCard } from "./lesson-assignment-card";
import { LessonQuizCard } from "./lesson-quiz-card";
import { LessonVideoEmbed } from "./lesson-video-embed";
import { TrackedAudio, TrackedLessonVideo } from "./tracked-media";
import { LiveSession } from "./live-class-card";

type LessonPlayerContent = z.infer<typeof lessonPlayerContentSchema>;
type PlayerFile = Extract<LessonPlayerContent, { kind: "file" }>["file"];

type LessonBodyProps = {
  title: string;
  content: LessonPlayerContent | null | undefined;
  videoProvider?: string | null | undefined;
  videoUrl?: string | null | undefined;
  /** The Studio preview: buttons that act for a learner (Start quiz) are off. */
  preview?: boolean;
};

const cardClassName = "space-y-3 rounded-xl border border-border bg-card p-5";
const primaryActionClassName =
  "inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";
const secondaryActionClassName =
  "inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";

function Notice({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground"
    >
      {children}
    </p>
  );
}

function CardHeading({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden="true" className="text-primary">
        {icon}
      </span>
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
    </div>
  );
}

function Notes({ body }: { body: string | null }) {
  return body ? <ArticleMarkdown text={body} /> : null;
}

function FileDownload({ file, label }: { file: NonNullable<PlayerFile>; label: string }) {
  return (
    <a
      href={file.url}
      target="_blank"
      rel="noopener noreferrer"
      className={secondaryActionClassName}
    >
      <Download className="h-4 w-4" aria-hidden="true" />
      {label}
    </a>
  );
}

function FileLesson({
  fileType,
  file,
  title,
}: {
  fileType: "audio" | "pdf" | "slides" | "scorm";
  file: PlayerFile;
  title: string;
}) {
  if (fileType === "scorm") {
    return <Notice>This interactive lesson can&apos;t be opened here yet.</Notice>;
  }
  if (!file) {
    return <Notice>The file for this lesson isn&apos;t available yet.</Notice>;
  }

  if (fileType === "audio") {
    return (
      <section className={cardClassName} aria-label="Audio">
        <CardHeading icon={<Music className="h-5 w-5" />} title={file.name} />
        <TrackedAudio src={file.url} className="w-full" label={title}>
          <FileDownload file={file} label="Download audio" />
        </TrackedAudio>
      </section>
    );
  }

  const isPdf = (file.contentType ?? "").toLowerCase().includes("pdf");
  if (isPdf) {
    return (
      <section className="space-y-3" aria-label={fileType === "pdf" ? "PDF" : "Slides"}>
        <iframe
          src={file.url}
          title={title}
          className="h-[75vh] min-h-[24rem] w-full rounded-xl border border-border bg-card"
        />
        <div className="flex flex-wrap gap-2">
          <a
            href={file.url}
            target="_blank"
            rel="noopener noreferrer"
            className={secondaryActionClassName}
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Open in a new tab
          </a>
        </div>
      </section>
    );
  }

  // Slide decks (.pptx, .key) can't be shown in the browser safely; offer them.
  return (
    <section className={cardClassName} aria-label="Slides">
      <CardHeading icon={<FileText className="h-5 w-5" />} title={file.name} />
      <p className="text-sm text-muted-foreground">
        Download the slides to open them in PowerPoint, Keynote or Google Slides.
      </p>
      <FileDownload file={file} label="Download slides" />
    </section>
  );
}

/**
 * The main part of a lesson, by kind: an article, a video, a quiz, a live
 * class, a file or an assignment. Used by the learner player and by the
 * Studio preview, so authors see exactly what learners see. Never shows raw
 * data: anything missing gets a plain sentence instead.
 */
export function LessonBody({
  title,
  content,
  videoProvider,
  videoUrl,
  preview = false,
}: LessonBodyProps) {
  const hasVideo = Boolean(videoProvider && videoUrl);
  const video =
    hasVideo && videoProvider && videoUrl ? (
      <LessonVideoEmbed
        provider={videoProvider}
        url={videoUrl}
        title={title}
        className="aspect-video w-full rounded-xl border border-border"
      />
    ) : null;

  if (!content) {
    return video ?? <Notice>This lesson has no content yet.</Notice>;
  }

  switch (content.kind) {
    case "video":
      return (
        <div className="space-y-6">
          {/* YouTube and Vimeo report what's watched, so the lesson can
              complete by itself (tracked-media.tsx). */}
          {hasVideo && videoUrl && (videoProvider === "youtube" || videoProvider === "vimeo") ? (
            <TrackedLessonVideo
              url={videoUrl}
              title={title}
              className="aspect-video w-full rounded-xl border border-border"
              fallback={video}
            />
          ) : (
            (video ?? <Notice>The video for this lesson isn&apos;t available yet.</Notice>)
          )}
          <Notes body={content.body} />
        </div>
      );

    case "quiz":
      if (content.assessmentId && content.quiz) {
        return (
          <div className="space-y-6">
            <LessonQuizCard
              assessmentId={content.assessmentId}
              quiz={content.quiz}
              preview={preview}
            />
            <Notes body={content.body} />
          </div>
        );
      }
      return (
        <div className="space-y-6">
          <section className={cardClassName} aria-label="Quiz">
            <CardHeading icon={<ClipboardCheck className="h-5 w-5" />} title="Quiz" />
            {content.assessmentId ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Answer the questions to check what you&apos;ve learned.
                </p>
                <Link
                  href={`/assessments/${encodeURIComponent(content.assessmentId)}`}
                  className={primaryActionClassName}
                >
                  Start quiz
                </Link>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">This quiz isn&apos;t ready yet.</p>
            )}
          </section>
          <Notes body={content.body} />
        </div>
      );

    case "live":
      return (
        <div className="space-y-6">
          {video}
          <LiveSession live={content.live} title={title} />
          <Notes body={content.body} />
        </div>
      );

    case "file":
      return (
        <div className="space-y-6">
          {video}
          <FileLesson fileType={content.fileType} file={content.file} title={title} />
          <Notes body={content.body} />
        </div>
      );

    case "assignment":
      return (
        <div className="space-y-6">
          {content.assessmentId ? (
            <LessonAssignmentCard
              assessmentId={content.assessmentId}
              summary={content.quiz ?? null}
              dueAt={content.dueAt}
              maxMarks={content.maxMarks ?? null}
              preview={preview}
            />
          ) : (
            <Notice>This assignment isn&apos;t open for hand-in yet.</Notice>
          )}
          {content.body ? (
            <ArticleMarkdown text={content.body} />
          ) : (
            <Notice>This assignment has no instructions yet.</Notice>
          )}
        </div>
      );

    case "article":
      if (content.body) {
        return (
          <div className="space-y-6">
            <ArticleReadingAids body={content.body} />
            {video}
            <ArticleMarkdown text={content.body} headingAnchors />
          </div>
        );
      }
      return video ?? <Notice>This lesson has no content yet.</Notice>;
  }
}
