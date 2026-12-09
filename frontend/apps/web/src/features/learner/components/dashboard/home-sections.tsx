"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * Open/close sections on the learner home (owner, 9 Dec). Every section starts
 * open; a learner who folds one away finds it folded on their next visit (on
 * this browser). The heading is the toggle, so the section keeps its name for
 * screen readers; links such as "See all" sit beside it, not inside it.
 */

function storageKey(id: string): string {
  return `atlas.learner.home.${id}.open`;
}

function readStoredOpen(id: string): boolean | null {
  try {
    const stored = window.localStorage.getItem(storageKey(id));
    return stored === "1" ? true : stored === "0" ? false : null;
  } catch {
    return null;
  }
}

function storeOpen(id: string, open: boolean): void {
  try {
    window.localStorage.setItem(storageKey(id), open ? "1" : "0");
  } catch {
    // Private mode or storage full: the choice just isn't remembered.
  }
}

const quietLinkClass =
  "inline-flex items-center gap-1.5 rounded text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

type CollapsibleSectionProps = {
  /** Remembers this section's state; keep it stable. */
  id: string;
  title: string;
  /** One line under the title. */
  description?: string | undefined;
  /** Shown under the title only while the section is folded, e.g. "3 certificates". */
  closedSummary?: string | undefined;
  /** Beside the heading, e.g. a "See all" link. */
  action?: ReactNode;
  /** Under the heading row, open or not, e.g. an overall score. */
  aside?: ReactNode;
  /** "card" draws the section as a card; "plain" leaves the content to draw its own. */
  variant?: "card" | "plain";
  className?: string;
  children: ReactNode;
};

export function CollapsibleSection({
  id,
  title,
  description,
  closedSummary,
  action,
  aside,
  variant = "plain",
  className = "",
  children,
}: CollapsibleSectionProps) {
  const headingId = useId();
  const panelId = useId();
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const stored = readStoredOpen(id);
    if (stored !== null) setOpen(stored);
  }, [id]);

  function toggle() {
    setOpen((current) => {
      const next = !current;
      storeOpen(id, next);
      return next;
    });
  }

  const card = variant === "card";

  return (
    <section
      aria-labelledby={headingId}
      className={`${card ? "rounded-2xl border border-border bg-card p-5 shadow-sm" : ""} ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="m-0 min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={toggle}
            className="group flex w-full items-start gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <span className="min-w-0 flex-1">
              <span
                id={headingId}
                className="block text-lg font-bold tracking-tight text-foreground"
              >
                {title}
              </span>
              {description ? (
                <span className="block text-sm font-normal text-muted-foreground">
                  {description}
                </span>
              ) : null}
              {!open && closedSummary ? (
                <span className="mt-0.5 block text-sm font-medium text-muted-foreground">
                  {closedSummary}
                </span>
              ) : null}
            </span>
            <span className="mt-0.5 flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-sm font-medium text-muted-foreground group-hover:bg-muted group-hover:text-foreground">
              <span className="sr-only">{open ? `Hide ${title}` : `Show ${title}`}</span>
              <ChevronDown
                aria-hidden="true"
                className={`h-4 w-4 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
              />
            </span>
          </button>
        </h2>
        {action ? <div className="mt-1 shrink-0">{action}</div> : null}
      </div>
      {aside}

      {/* Rows 0fr -> 1fr slides the content open; folded, it's inert (out of the tab order). */}
      <div
        id={panelId}
        inert={!open}
        className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        {/* Padding keeps card shadows and focus rings from being clipped. */}
        <div className="-m-2 min-h-0 overflow-hidden p-2">
          <div className="pt-3">{children}</div>
        </div>
      </div>
    </section>
  );
}

/**
 * A list that shows its first few rows, with "Show all N" to see the rest in
 * place (owner, 9 Dec: "Your courses" on the home).
 */
export function ShowMoreList({
  items,
  initialCount,
  noun,
  listClassName,
}: {
  items: ReactNode[];
  initialCount: number;
  /** Plural, e.g. "courses". */
  noun: string;
  listClassName: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const hidden = items.length - initialCount;
  const shown = expanded || hidden <= 0 ? items : items.slice(0, initialCount);

  return (
    <>
      <ul id={listId} className={listClassName}>
        {shown}
      </ul>
      {hidden > 0 ? (
        <p className="mt-3">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => {
              setExpanded((current) => !current);
            }}
            className={quietLinkClass}
          >
            {expanded ? "Show fewer" : `Show all ${String(items.length)} ${noun}`}
            <ChevronDown
              aria-hidden="true"
              className={`h-4 w-4 transition-transform duration-200 motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
            />
          </button>
        </p>
      ) : null}
    </>
  );
}
