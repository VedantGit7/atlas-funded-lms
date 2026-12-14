"use client";

/**
 * Learner header notification preview.
 *
 * Same interaction model as the admin popover (click bell → panel), restyled
 * for the learner shell: brand tokens, no mark-all-read, footer to the inbox.
 */

import { useEffect, useId, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { cn } from "@atlas/design-system/lib/cn";
import { clientApi } from "../../../lib/client-api";
import dynamic from "next/dynamic";
import {
  countUnread,
  PREVIEW_LIMIT,
  type NotificationListResponse,
} from "../learner-notification-preview";

const loadPanel = () => import("./LearnerNotificationPanel");

// The panel loads when it is first opened (audit H16 learner budget).
const LearnerNotificationPanel = dynamic(
  () => loadPanel().then((m) => ({ default: m.LearnerNotificationPanel })),
  { ssr: false },
);

/** Starts the download as the pointer or focus reaches the bell, so it opens without a wait. */
function preparePanel() {
  loadPanel().catch(() => undefined);
}

type LearnerNotificationPopoverProps = {
  initialUnreadCount?: number | null;
};

export function LearnerNotificationPopover({
  initialUnreadCount = null,
}: LearnerNotificationPopoverProps) {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const [open, setOpen] = useState(false);
  const [badgeUnread, setBadgeUnread] = useState(() =>
    initialUnreadCount != null && initialUnreadCount > 0 ? initialUnreadCount : 0,
  );

  useEffect(() => {
    let cancelled = false;

    async function refreshBadge() {
      try {
        const response = await clientApi.get<NotificationListResponse>(
          `/api/v1/me/notifications?limit=${PREVIEW_LIMIT}`,
        );
        if (!cancelled) {
          setBadgeUnread(countUnread(response.data));
        }
      } catch {
        // Badge is non-critical; ignore transient failures.
      }
    }

    void refreshBadge();
    const interval = window.setInterval(() => {
      void refreshBadge();
    }, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const badgeLabel =
    badgeUnread > 0
      ? `Notifications, ${badgeUnread > 99 ? "99+" : String(badgeUnread)} unread`
      : "Notifications";

  // Below sm the panel is placed against the shell header, not the bell: other
  // controls sit to the bell's right, so a panel ending at the bell ran off the left edge.
  return (
    <div className="sm:relative" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={badgeLabel}
        className={cn(
          "relative flex h-10 w-10 items-center justify-center rounded-full text-[var(--muted-foreground)] transition-colors duration-150 ease-out",
          "hover:bg-[var(--muted)] hover:text-[var(--foreground)]",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]",
          open ? "bg-[var(--muted)] text-[var(--foreground)]" : "",
        )}
        onPointerEnter={preparePanel}
        onFocus={preparePanel}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        <Bell className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
        {badgeUnread > 0 ? (
          <span
            className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--foreground)] px-1 text-[10px] font-bold leading-none text-[var(--background)] ring-2 ring-[var(--background)]"
            aria-hidden="true"
          >
            {badgeUnread > 9 ? "9+" : String(badgeUnread)}
          </span>
        ) : null}
      </button>

      {open ? (
        <LearnerNotificationPanel
          id={panelId}
          onClose={() => {
            setOpen(false);
          }}
          onUnreadChange={setBadgeUnread}
        />
      ) : null}
    </div>
  );
}
