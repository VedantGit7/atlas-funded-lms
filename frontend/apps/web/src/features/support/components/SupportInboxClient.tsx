"use client";

import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, MessageSquarePlus, PenLine, Send } from "lucide-react";
import { ClientApiError } from "../../../lib/client-api";
import { formatDateTime } from "../../../lib/format/academy-format";
import {
  getSupportConversation,
  listSupportConversations,
  replyToSupportConversation,
  startSupportConversation,
  type SupportConversationSummary,
  type SupportThread,
} from "../support-api";

/** What the right-hand pane shows: a new-message form or one conversation. */
type Pane = { kind: "new" } | { kind: "thread"; id: string } | { kind: "none" };

const fieldClassName =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const primaryButtonClassName =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ClientApiError ? error.message : fallback;
}

function shortDate(value: string): string {
  return formatDateTime(value, { day: "numeric", month: "short" });
}

function longDate(value: string): string {
  return formatDateTime(value, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Contact support (QA R2 H27, decision D1: support inbox on). A learner
 * writes to the academy, reads staff replies and answers back. Staff see the
 * same conversation in Admin › Messenger.
 */
export function SupportInboxClient({
  initialConversationId,
}: {
  initialConversationId: string | null;
}) {
  const [conversations, setConversations] = useState<SupportConversationSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [pane, setPane] = useState<Pane>(
    initialConversationId ? { kind: "thread", id: initialConversationId } : { kind: "none" },
  );

  const loadList = useCallback(async () => {
    setListError(null);
    try {
      const response = await listSupportConversations();
      setConversations(response.data.items);
      return response.data.items;
    } catch (error) {
      setListError(errorText(error, "Your messages couldn't be loaded. Try again."));
      return [];
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList().then((items) => {
      // First visit with nothing sent yet: open the form straight away.
      if (items.length === 0 && !initialConversationId) setPane({ kind: "new" });
    });
  }, [loadList, initialConversationId]);

  const showDetailOnPhone = pane.kind !== "none";

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Contact support</h1>
          <p className="text-sm text-muted-foreground">
            Write to the academy team about your account, a course, a payment or anything else.
            Replies appear here, and you get a notification when one arrives.
          </p>
        </div>
        <button
          type="button"
          className={primaryButtonClassName}
          onClick={() => {
            setPane({ kind: "new" });
          }}
        >
          <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
          New message
        </button>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
        <section
          aria-labelledby="support-list-heading"
          className={`${showDetailOnPhone ? "hidden lg:block" : ""} rounded-xl border border-border bg-card`}
        >
          <h2
            id="support-list-heading"
            className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground"
          >
            Your messages
          </h2>
          {listLoading ? (
            <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
              Loading…
            </p>
          ) : listError ? (
            <p role="alert" className="px-4 py-6 text-sm text-destructive-text">
              {listError}
            </p>
          ) : conversations.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              You haven&apos;t written to support yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {conversations.map((conversation) => (
                <li key={conversation.id}>
                  <ConversationRow
                    conversation={conversation}
                    active={pane.kind === "thread" && pane.id === conversation.id}
                    onOpen={() => {
                      setPane({ kind: "thread", id: conversation.id });
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          className={`${showDetailOnPhone ? "" : "hidden lg:block"} min-w-0 rounded-xl border border-border bg-card`}
        >
          {pane.kind !== "none" ? (
            <button
              type="button"
              className="flex items-center gap-1.5 px-4 pt-3 text-sm font-medium text-primary lg:hidden"
              onClick={() => {
                setPane({ kind: "none" });
              }}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Your messages
            </button>
          ) : null}
          {pane.kind === "new" ? (
            <NewMessageForm
              onSent={(thread) => {
                setPane({ kind: "thread", id: thread.id });
                void loadList();
              }}
            />
          ) : pane.kind === "thread" ? (
            <ThreadView
              key={pane.id}
              conversationId={pane.id}
              onReplied={() => {
                void loadList();
              }}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
              <PenLine className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">
                Open a conversation, or start a new message.
              </p>
              <p className="text-sm text-muted-foreground">
                Quick answers may already be in the{" "}
                <Link href="/help" className="font-medium text-primary hover:underline">
                  Help Center
                </Link>
                .
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ConversationRow({
  conversation,
  active,
  onOpen,
}: {
  conversation: SupportConversationSummary;
  active: boolean;
  onOpen: () => void;
}) {
  const last = conversation.lastMessage;
  const replied = last?.fromStaff === true;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "true" : undefined}
      className={`block w-full px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
        active ? "bg-muted" : "hover:bg-muted/60"
      }`}
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="truncate text-sm font-semibold text-foreground">
          {conversation.subject ?? "Message to support"}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {shortDate(conversation.updatedAt)}
        </span>
      </span>
      {last ? (
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {replied ? "Support: " : "You: "}
          {last.preview}
        </span>
      ) : null}
      <span
        className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
          replied ? "bg-success/15 text-success-text" : "bg-muted text-muted-foreground"
        }`}
      >
        {replied ? "Support replied" : "Waiting for a reply"}
      </span>
    </button>
  );
}

function NewMessageForm({ onSent }: { onSent: (thread: SupportThread) => void }) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (!subject.trim() || !body.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await startSupportConversation({
        subject: subject.trim(),
        body: body.trim(),
      });
      onSent(response.data);
    } catch (caught) {
      setError(errorText(caught, "Your message couldn't be sent. Try again."));
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="space-y-4 p-4 sm:p-6"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <h2 className="text-base font-semibold text-foreground">New message to support</h2>
      <div className="space-y-1.5">
        <label htmlFor="support-subject" className="text-sm font-medium text-foreground">
          Subject
        </label>
        <input
          id="support-subject"
          value={subject}
          maxLength={200}
          required
          onChange={(event) => {
            setSubject(event.target.value);
          }}
          className={fieldClassName}
          placeholder="For example: Can't open the lesson video"
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="support-body" className="text-sm font-medium text-foreground">
          Message
        </label>
        <textarea
          id="support-body"
          value={body}
          maxLength={5000}
          required
          rows={7}
          onChange={(event) => {
            setBody(event.target.value);
          }}
          className={`${fieldClassName} resize-y`}
          aria-describedby="support-body-hint"
        />
        <p id="support-body-hint" className="text-xs text-muted-foreground">
          Name the course or lesson, and say what you expected and what happened instead.
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive-text">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={sending || !subject.trim() || !body.trim()}
        className={primaryButtonClassName}
      >
        <Send className="h-4 w-4" aria-hidden="true" />
        {sending ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}

function ThreadView({
  conversationId,
  onReplied,
}: {
  conversationId: string;
  onReplied: () => void;
}) {
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await getSupportConversation(conversationId);
      setThread(response.data);
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof ClientApiError && caught.status === 404
          ? "This conversation wasn't found."
          : errorText(caught, "This conversation couldn't be loaded. Try again."),
      );
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [thread?.messages.length]);

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (!reply.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      await replyToSupportConversation(conversationId, reply.trim());
      setReply("");
      await load();
      onReplied();
    } catch (caught) {
      setError(errorText(caught, "Your reply couldn't be sent. Try again."));
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
        Loading conversation…
      </p>
    );
  }

  if (!thread) {
    return (
      <p role="alert" className="p-6 text-sm text-destructive-text">
        {error ?? "This conversation couldn't be loaded."}
      </p>
    );
  }

  return (
    <div className="flex min-h-[28rem] flex-col">
      <div className="border-b border-border px-4 py-3 sm:px-6">
        <h2 className="text-base font-semibold text-foreground">
          {thread.subject ?? "Message to support"}
        </h2>
        <p className="text-xs text-muted-foreground">
          Started {longDate(thread.messages[0]?.sentAt ?? thread.updatedAt)}
        </p>
      </div>

      <ol className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6" aria-label="Messages">
        {thread.messages.map((message) => (
          <li
            key={message.id}
            className={`flex flex-col gap-1 ${message.fromYou ? "items-end" : "items-start"}`}
          >
            <span className="text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">
                {message.fromYou ? "You" : `${message.senderName ?? "Academy team"} · Support`}
              </span>{" "}
              · <time dateTime={message.sentAt}>{longDate(message.sentAt)}</time>
            </span>
            <p
              className={`max-w-[42rem] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                message.fromYou
                  ? "rounded-br-md bg-primary text-primary-foreground"
                  : "rounded-bl-md bg-muted text-foreground"
              }`}
            >
              {message.body}
            </p>
          </li>
        ))}
        <div ref={endRef} />
      </ol>

      <form
        className="space-y-2 border-t border-border px-4 py-4 sm:px-6"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        {thread.status !== "open" ? (
          <p className="text-xs text-muted-foreground">
            Support closed this conversation. Writing again reopens it.
          </p>
        ) : null}
        <label htmlFor="support-reply" className="sr-only">
          Your reply
        </label>
        <textarea
          id="support-reply"
          value={reply}
          maxLength={5000}
          rows={3}
          onChange={(event) => {
            setReply(event.target.value);
          }}
          className={`${fieldClassName} resize-y`}
          placeholder="Write a reply"
        />
        {error ? (
          <p role="alert" className="text-sm text-destructive-text">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={sending || !reply.trim()}
          className={primaryButtonClassName}
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          {sending ? "Sending…" : "Send reply"}
        </button>
      </form>
    </div>
  );
}
