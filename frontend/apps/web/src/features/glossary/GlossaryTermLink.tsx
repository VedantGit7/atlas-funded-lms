"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import type { PublicGlossaryTermResponse } from "@atlas/contracts/glossary/glossary.schemas";
import { clientApi } from "../../lib/client-api";

type Definition = { term: string; shortDefinition: string } | null;

/** Definitions already read on this page, so each term is fetched once. */
const definitions = new Map<string, Promise<Definition>>();

function loadDefinition(slug: string): Promise<Definition> {
  let pending = definitions.get(slug);
  if (!pending) {
    pending = clientApi
      .get<PublicGlossaryTermResponse>(
        `/api/v1/public/glossary/${encodeURIComponent(slug)}`,
        "glossary-term",
      )
      .then((response) => ({
        term: response.data.term,
        shortDefinition: response.data.shortDefinition,
      }))
      .catch(() => null);
    definitions.set(slug, pending);
  }
  return pending;
}

/**
 * A glossary word inside a lesson (competitor plan #3): the article links it
 * as `[stop loss](glossary:stop-loss)`. Pointing at it or focusing it shows the
 * short definition; clicking opens the term's page.
 */
export function GlossaryTermLink({ slug, label }: { slug: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [definition, setDefinition] = useState<Definition | undefined>(undefined);
  const closeTimer = useRef<number | null>(null);
  const cardId = useId();

  function show() {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    setOpen(true);
    if (definition === undefined) {
      void loadDefinition(slug).then(setDefinition);
    }
  }

  function hide() {
    closeTimer.current = window.setTimeout(() => {
      setOpen(false);
    }, 120);
  }

  return (
    <span className="relative inline-block" onMouseEnter={show} onMouseLeave={hide}>
      <Link
        href={`/glossary/${encodeURIComponent(slug)}`}
        onFocus={show}
        onBlur={hide}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
        aria-describedby={open && definition ? cardId : undefined}
        className="font-medium text-foreground underline decoration-primary decoration-dotted decoration-2 underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label}
      </Link>
      {open && definition !== null ? (
        <span
          id={cardId}
          role="tooltip"
          className="absolute left-0 top-full z-20 mt-2 block w-72 rounded-xl border border-border bg-card p-4 text-left shadow-lg motion-safe:animate-in motion-safe:fade-in-0"
        >
          {definition === undefined ? (
            <span className="block text-sm text-muted-foreground">Loading…</span>
          ) : (
            <>
              <span className="block text-sm font-semibold text-foreground">{definition.term}</span>
              <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                {definition.shortDefinition}
              </span>
              <span className="mt-2 block text-xs font-semibold text-primary">
                Open in the glossary
              </span>
            </>
          )}
        </span>
      ) : null}
    </span>
  );
}
