"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { ClientApiError, clientApi } from "../../lib/client-api";
import { formatDateTime } from "../../lib/format/academy-format";
import { authorDisplayName, initials } from "../community/community-view";
import { renderStructuredBody } from "../community/components/structured-body";
import type {
  communityAuthorSchema,
  structuredBodySchema,
} from "@atlas/contracts/community/community.dto";

type StructuredBody = z.infer<typeof structuredBodySchema>;

type CommentItem = {
  id: string;
  authorMembershipId: string;
  /** Who wrote it, by name (S1.13: comments showed no author at all). */
  author?: z.infer<typeof communityAuthorSchema>;
  bodyJson: StructuredBody;
  createdAt?: string;
};

type LessonCommentsPanelProps = {
  lessonId: string;
};

export function LessonCommentsPanel({ lessonId }: LessonCommentsPanelProps) {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoading(true);
    void clientApi
      .get<{ data: { items: CommentItem[] } }>(`/api/v1/lessons/${lessonId}/comments`)
      .then((response) => {
        setComments(response.data.items);
      })
      .catch((loadError: unknown) => {
        setComments([]);
        if (loadError instanceof ClientApiError) {
          setError(loadError.message);
        }
      })
      .finally(() => {
        setLoading(false);
      });
  }, [lessonId]);

  async function submitComment() {
    const text = draft.trim();
    if (!text || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const bodyJson: StructuredBody = {
        version: 1,
        blocks: [{ type: "paragraph", children: [{ type: "text", text }] }],
      };
      const response = await clientApi.post<{ data: CommentItem }>(
        `/api/v1/lessons/${lessonId}/comments`,
        { bodyJson },
        "lesson-comment-create",
        { successMessage: "Comment posted" },
      );
      setComments((current) => [...current, response.data]);
      setDraft("");
    } catch (submitError) {
      setError(
        submitError instanceof ClientApiError ? submitError.message : "Unable to post comment.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="space-y-4 rounded border p-4">
      <h2 className="text-lg font-semibold">Comments</h2>
      {loading ? <p className="text-sm opacity-70">Loading comments…</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive-text">
          {error}
        </p>
      ) : null}
      {!loading && !error && comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No comments yet. Ask a question or share what you took from this lesson.
        </p>
      ) : null}
      <ul className="space-y-3">
        {comments.map((comment) => {
          const name = authorDisplayName(comment.author);
          return (
            <li key={comment.id} className="flex gap-3 rounded-md border bg-muted/30 p-3 text-sm">
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground"
              >
                {initials(name)}
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold text-foreground">{name}</span>
                  {comment.createdAt ? (
                    <time dateTime={comment.createdAt} className="text-xs text-muted-foreground">
                      {formatDateTime(comment.createdAt, {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </time>
                  ) : null}
                </p>
                <div className="break-words">{renderStructuredBody(comment.bodyJson)}</div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="space-y-2">
        <textarea
          className="min-h-[5rem] w-full rounded-md border bg-background px-3 py-2 text-sm"
          placeholder="Add a comment"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
        <button
          type="button"
          className="rounded-md border bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
          disabled={submitting || !draft.trim()}
          onClick={() => {
            void submitComment();
          }}
        >
          {submitting ? "Posting…" : "Post comment"}
        </button>
      </div>
    </section>
  );
}
