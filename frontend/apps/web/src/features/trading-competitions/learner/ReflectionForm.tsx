"use client";

import { useState, type SyntheticEvent } from "react";
import { Loader2 } from "lucide-react";
import { ClientApiError } from "../../../lib/client-api";
import { saveReflection } from "../competition-api";

const PROMPTS = [
  "What did you do well, and what would you do differently?",
  "Which rule was hardest to follow, and why?",
  "How did you react when the market moved sharply?",
];

export function ReflectionForm({
  competitionId,
  initial,
  required,
  open,
}: {
  competitionId: string;
  initial: string | null;
  required: boolean;
  /** Reflections can be written until the results are confirmed. */
  open: boolean;
}) {
  const [text, setText] = useState(initial ?? "");
  const [saved, setSaved] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (text.trim().length < 20) {
      setError("Write at least a few sentences.");
      return;
    }
    setBusy(true);
    try {
      const result = await saveReflection(competitionId, text.trim());
      setSaved(result.data.reflection);
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return saved ? (
      <p className="m-0 whitespace-pre-line text-sm leading-relaxed text-foreground">{saved}</p>
    ) : (
      <p className="m-0 text-sm text-muted-foreground">No reflection was written.</p>
    );
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)} noValidate>
      <p className="m-0 text-sm text-muted-foreground">
        {required
          ? "Your entry counts as finished once you write this."
          : "Writing it down is how the lessons stick."}{" "}
        Some questions to start with:
      </p>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-foreground marker:text-muted-foreground">
        {PROMPTS.map((prompt) => (
          <li key={prompt}>{prompt}</li>
        ))}
      </ul>
      <label className="sr-only" htmlFor="competition-reflection">
        Your reflection
      </label>
      <textarea
        id="competition-reflection"
        className="min-h-40 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm leading-relaxed text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25"
        maxLength={8000}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      {error ? (
        <p role="alert" className="m-0 text-sm text-destructive-text">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
          ) : null}
          {saved ? "Save changes" : "Save reflection"}
        </button>
        {saved && saved === text.trim() ? (
          <span role="status" className="text-sm text-success-text">
            Saved
          </span>
        ) : null}
      </div>
    </form>
  );
}
