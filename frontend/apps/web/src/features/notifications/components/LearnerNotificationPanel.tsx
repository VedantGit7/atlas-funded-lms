"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { Bell, Loader2, Settings } from "lucide-react";
import { cn } from "@atlas/design-system/lib/cn";
import { dropdownPanelEnterEndClassName } from "@atlas/design-system/lib/dropdown-motion";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import type { InboxItem } from "../notifications-inbox-utils";
import {
  countUnread,
  PREVIEW_LIMIT,
  type NotificationListResponse,
} from "../learner-notification-preview";
import { LearnerNotificationList } from "./LearnerNotificationList";

type LearnerNotificationPanelProps = {
  id: string;
  onClose: () => void;
  onUnreadChange: Dispatch<SetStateAction<number>>;
};

/** What the learner's bell opens. Loaded on first use, not with every page (H16). */
export function LearnerNotificationPanel({
  id,
  onClose,
  onUnreadChange,
}: LearnerNotificationPanelProps) {
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [items, setItems] = useState<InboxItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await clientApi.get<NotificationListResponse>(
        `/api/v1/me/notifications?limit=${PREVIEW_LIMIT}`,
      );
      setItems(response.data);
      setNextCursor(response.page.nextCursor);
      setHasMore(response.page.hasMore);
      onUnreadChange(countUnread(response.data));
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "Unable to load notifications.");
    } finally {
      setLoading(false);
    }
  }, [onUnreadChange]);

  useEffect(() => {
    void loadPreview();
    headingRef.current?.focus();
  }, [loadPreview]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const response = await clientApi.get<NotificationListResponse>(
        `/api/v1/me/notifications?limit=${PREVIEW_LIMIT}&cursor=${nextCursor}`,
      );
      const merged = [...items, ...response.data];
      setItems(merged);
      onUnreadChange(countUnread(merged));
      setNextCursor(response.page.nextCursor);
      setHasMore(response.page.hasMore);
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "Unable to load more.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function openItem(item: InboxItem) {
    if (!item.read) {
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, read: true, readAt: new Date().toISOString() } : row,
        ),
      );
      onUnreadChange((count) => Math.max(0, count - 1));

      try {
        await clientApi.post<{ data: { id: string; read: true; readAt: string } }>(
          `/api/v1/me/notifications/${item.id}/read`,
          {},
          `notification-read-${item.id}`,
        );
      } catch {
        // Still navigate even if mark-read fails; revert local unread state.
        setItems((prev) =>
          prev.map((row) => (row.id === item.id ? { ...row, read: false, readAt: null } : row)),
        );
        onUnreadChange((count) => count + 1);
      }
    }
    onClose();
    router.push(item.actionPath || "/notifications");
  }

  return (
    <div
      id={id}
      role="dialog"
      aria-label="Notifications"
      aria-modal="false"
      className={cn(
        dropdownPanelEnterEndClassName,
        "absolute inset-x-4 top-[calc(100%+0.5rem)] z-50 flex flex-col sm:left-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-[22rem] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-card shadow-[0_18px_45px_color-mix(in_srgb,var(--foreground)_14%,transparent)]",
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-sm font-semibold text-[var(--foreground)] outline-none"
        >
          Notifications
        </h2>
        <Link
          href="/profile/notifications"
          prefetch={false}
          onClick={() => {
            onClose();
          }}
          className="inline-flex min-h-8 items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[var(--primary)] transition-colors hover:bg-[var(--muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        >
          <Settings className="h-3.5 w-3.5" aria-hidden="true" strokeWidth={1.75} />
          Settings
        </Link>
      </div>

      <div className="max-h-[min(70vh,22rem)] overflow-y-auto overscroll-contain">
        {loading ? (
          <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading notifications">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex animate-pulse gap-3">
                <div className="h-9 w-9 shrink-0 rounded-full bg-[var(--muted)]" />
                <div className="flex-1 space-y-2 py-1">
                  <div className="h-3 w-2/3 rounded bg-[var(--muted)]" />
                  <div className="h-3 w-full rounded bg-[var(--muted)]" />
                </div>
              </div>
            ))}
          </div>
        ) : error && items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[var(--destructive)]" role="alert">
            {error}
          </p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--muted)] text-[var(--primary)]">
              <Bell className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
            </div>
            <p className="text-sm font-medium text-[var(--foreground)]">All caught up</p>
            <p className="text-xs text-[var(--muted-foreground)]">
              Updates from your courses and community will show up here.
            </p>
          </div>
        ) : (
          <LearnerNotificationList
            items={items}
            onOpen={(item) => {
              void openItem(item);
            }}
          />
        )}

        {error && items.length > 0 ? (
          <p className="border-t border-[var(--border)] px-4 py-2 text-xs text-[var(--destructive)]">
            {error}
          </p>
        ) : null}

        {hasMore ? (
          <div className="border-t border-[var(--border)] p-2">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => {
                void loadMore();
              }}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-[var(--radius)] px-3 py-2 text-xs font-medium text-[var(--primary)] transition-colors hover:bg-[var(--muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:opacity-60"
            >
              {loadingMore ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Loading…
                </>
              ) : (
                "Load older"
              )}
            </button>
          </div>
        ) : null}
      </div>

      <div className="border-t border-[var(--border)] bg-[var(--muted)] p-2">
        <Link
          href="/notifications"
          prefetch={false}
          onClick={() => {
            onClose();
          }}
          className="flex min-h-10 w-full items-center justify-center rounded-[var(--radius)] bg-primary px-3 py-2.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        >
          Open notifications
        </Link>
      </div>
    </div>
  );
}
