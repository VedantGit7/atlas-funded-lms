"use client";

import { Search } from "lucide-react";
import { useEffect, useId, useState } from "react";
import {
  fieldClassName,
  ghostButtonClassName,
  helperClassName,
  labelClassName,
} from "./certificate-template-admin-shared";

export type CertificateSearchOption = {
  id: string;
  label: string;
  detail?: string | null | undefined;
};

const SEARCH_DELAY_MS = 250;

/**
 * Picks one thing from a list too long for a dropdown. It opens with the first
 * few and searches the whole academy as you type, so nobody is out of reach.
 */
export function CertificateSearchField({
  label,
  placeholder,
  emptyMessage,
  errorMessage,
  value,
  onChange,
  search,
}: {
  label: string;
  placeholder: string;
  /** Shown when there is nothing to pick at all, before any search. */
  emptyMessage: string;
  errorMessage: string;
  value: CertificateSearchOption | null;
  onChange: (option: CertificateSearchOption | null) => void;
  /** Must keep its identity between renders. */
  search: (term: string) => Promise<CertificateSearchOption[]>;
}) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CertificateSearchOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const picked = value != null;

  useEffect(() => {
    if (picked) return;
    // A slow answer to an earlier search never replaces a newer one.
    let current = true;
    const term = query.trim();
    const timer = setTimeout(
      () => {
        search(term)
          .then((options) => {
            if (!current) return;
            setResults(options);
            setFailed(false);
          })
          .catch(() => {
            if (!current) return;
            setResults(null);
            setFailed(true);
          });
      },
      term ? SEARCH_DELAY_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [attempt, picked, query, search]);

  if (value) {
    return (
      <div>
        <p className={`${labelClassName} mb-2`}>{label}</p>
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)] px-4 py-2.5">
          <OptionText option={value} />
          <button
            type="button"
            className={ghostButtonClassName}
            aria-label={`Change ${label.toLowerCase()}`}
            onClick={() => {
              setQuery("");
              onChange(null);
            }}
          >
            Change
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={inputId} className={`${labelClassName} mb-2 block`}>
        {label}
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-on-surface-variant)]"
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="text"
          autoComplete="off"
          value={query}
          placeholder={placeholder}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          className={`${fieldClassName} h-10 pl-10`}
        />
      </div>
      <div className="mt-2" aria-live="polite">
        {failed ? (
          <p className="flex items-center gap-2 text-xs text-[var(--admin-danger)]">
            {errorMessage}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => {
                setFailed(false);
                setAttempt((count) => count + 1);
              }}
            >
              Try again
            </button>
          </p>
        ) : results == null ? (
          <p className={helperClassName}>Loading…</p>
        ) : results.length === 0 ? (
          <p className={helperClassName}>
            {query.trim() ? `Nothing matches “${query.trim()}”.` : emptyMessage}
          </p>
        ) : (
          <ul
            aria-label={label}
            className="max-h-40 overflow-y-auto rounded-lg border border-[var(--admin-border)] p-1"
          >
            {results.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  className="flex w-full rounded-md px-3 py-2 text-left transition-colors hover:bg-[var(--admin-surface-high)] focus-visible:bg-[var(--admin-surface-high)] focus-visible:outline-none"
                  onClick={() => {
                    onChange(option);
                  }}
                >
                  <OptionText option={option} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function OptionText({ option }: { option: CertificateSearchOption }) {
  return (
    <span className="min-w-0">
      <span className="block truncate text-sm font-medium text-[var(--admin-on-surface)]">
        {option.label}
      </span>
      {option.detail ? (
        <span className="block truncate text-xs text-[var(--admin-on-surface-variant)]">
          {option.detail}
        </span>
      ) : null}
    </span>
  );
}
