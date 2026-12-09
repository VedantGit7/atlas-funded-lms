"use client";

import { useCallback, useEffect, useId, useState, type SyntheticEvent } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { ClientApiError } from "../../lib/client-api";
import { formatMoneyMinor } from "../../lib/format/academy-settings";
import { formatDate } from "../../lib/format/academy-format";
import { localDay } from "./habit-model";
import { readNumber } from "./risk-calculator-model";
import {
  addJournalEntry,
  deleteJournalEntry,
  listJournal,
  updateJournalEntry,
  type TradeJournalEntry,
  type TradeJournalInput,
  type TradeJournalSummary,
} from "./tools-api";

type FormState = {
  tradedOn: string;
  instrument: string;
  direction: "long" | "short";
  entryPrice: string;
  exitPrice: string;
  quantity: string;
  profitLoss: string;
  setup: string;
  notes: string;
  followedPlan: "yes" | "no" | "";
};

const inputClass =
  "h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25";

function emptyForm(): FormState {
  return {
    tradedOn: localDay(),
    instrument: "",
    direction: "long",
    entryPrice: "",
    exitPrice: "",
    quantity: "",
    profitLoss: "",
    setup: "",
    notes: "",
    followedPlan: "",
  };
}

function formFromEntry(entry: TradeJournalEntry): FormState {
  const text = (value: number | null) => (value === null ? "" : String(value));
  return {
    tradedOn: entry.tradedOn,
    instrument: entry.instrument,
    direction: entry.direction,
    entryPrice: text(entry.entryPrice),
    exitPrice: text(entry.exitPrice),
    quantity: text(entry.quantity),
    profitLoss: text(entry.profitLoss),
    setup: entry.setup ?? "",
    notes: entry.notes ?? "",
    followedPlan: entry.followedPlan === null ? "" : entry.followedPlan ? "yes" : "no",
  };
}

/** The form as the API takes it, or the first thing to fix. */
function toInput(form: FormState): { input: TradeJournalInput } | { error: string } {
  if (!form.tradedOn) return { error: "Choose the day of the trade." };
  if (!form.instrument.trim())
    return { error: "Enter the market you traded, like EURUSD or NIFTY." };
  const numbers: Array<[keyof FormState, string, boolean]> = [
    ["entryPrice", "entry price", true],
    ["exitPrice", "exit price", true],
    ["quantity", "size", true],
    ["profitLoss", "profit or loss", false],
  ];
  const parsed: Record<string, number | null> = {};
  for (const [key, label, mustBePositive] of numbers) {
    const value = readNumber(form[key]);
    if (value !== null && (Number.isNaN(value) || (mustBePositive && value <= 0))) {
      return { error: `Enter the ${label} as a number${mustBePositive ? " above zero" : ""}.` };
    }
    parsed[key] = value;
  }
  return {
    input: {
      tradedOn: form.tradedOn,
      instrument: form.instrument.trim(),
      direction: form.direction,
      entryPrice: parsed["entryPrice"] ?? null,
      exitPrice: parsed["exitPrice"] ?? null,
      quantity: parsed["quantity"] ?? null,
      profitLoss: parsed["profitLoss"] ?? null,
      setup: form.setup.trim() || null,
      notes: form.notes.trim() || null,
      followedPlan: form.followedPlan === "" ? null : form.followedPlan === "yes",
    },
  };
}

function money(amount: number, signed = false): string {
  const text = formatMoneyMinor(Math.round(Math.abs(amount) * 100));
  if (!signed || amount === 0) return amount < 0 ? `-${text}` : text;
  return amount > 0 ? `+${text}` : `-${text}`;
}

function percent(rate: number | null): string {
  return rate === null ? "–" : `${String(Math.round(rate * 100))}%`;
}

function errorMessage(error: unknown): string {
  return error instanceof ClientApiError ? error.message : "That didn't save. Try again.";
}

function EntryForm({
  initial,
  editing,
  onCancel,
  onSaved,
}: {
  initial: FormState;
  editing: TradeJournalEntry | null;
  onCancel: () => void;
  onSaved: (entry: TradeJournalEntry) => void;
}) {
  const id = useId();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = toInput(form);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError(null);
    setSaving(true);
    const request = editing
      ? updateJournalEntry(editing.id, result.input)
      : addJournalEntry(result.input);
    request
      .then((response) => {
        onSaved(response.data);
      })
      .catch((caught: unknown) => {
        setError(errorMessage(caught));
      })
      .finally(() => {
        setSaving(false);
      });
  };

  const field = (key: keyof FormState, label: string, extra: Record<string, string> = {}) => (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
      {label}
      <input
        className={inputClass}
        value={form[key]}
        onChange={(event) => {
          set(key, event.target.value as never);
        }}
        {...extra}
      />
    </label>
  );

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-labelledby={`${id}-title`}
      className="rounded-2xl border border-border bg-card p-5 sm:p-6"
    >
      <h2 id={`${id}-title`} className="m-0 mb-4 text-lg font-bold text-foreground">
        {editing ? "Edit trade" : "Add a trade"}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {field("tradedOn", "Day", { type: "date", max: localDay() })}
        {field("instrument", "Market", { maxLength: "40", placeholder: "EURUSD" })}
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1.5 p-0 text-sm font-medium text-foreground">Direction</legend>
          <div className="grid h-11 grid-cols-2 rounded-lg border border-border p-1">
            {(["long", "short"] as const).map((direction) => (
              <label
                key={direction}
                className={`flex cursor-pointer items-center justify-center rounded-md text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40 ${
                  form.direction === direction
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground"
                }`}
              >
                <input
                  type="radio"
                  name={`${id}-direction`}
                  value={direction}
                  checked={form.direction === direction}
                  onChange={() => {
                    set("direction", direction);
                  }}
                  className="sr-only"
                />
                {direction === "long" ? "Long" : "Short"}
              </label>
            ))}
          </div>
        </fieldset>
        {field("profitLoss", "Profit or loss", {
          inputMode: "decimal",
          placeholder: "-150 or 300",
        })}
        {field("entryPrice", "Entry price", { inputMode: "decimal" })}
        {field("exitPrice", "Exit price", { inputMode: "decimal" })}
        {field("quantity", "Size", { inputMode: "decimal" })}
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          Followed my plan?
          <select
            className={inputClass}
            value={form.followedPlan}
            onChange={(event) => {
              set("followedPlan", event.target.value as FormState["followedPlan"]);
            }}
          >
            <option value="">Not sure</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          {field("setup", "Setup", {
            maxLength: "120",
            placeholder: "Breakout retest, London open",
          })}
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground sm:col-span-2 lg:col-span-4">
          Notes
          <textarea
            className={`${inputClass} h-auto min-h-24 py-2.5`}
            maxLength={4000}
            value={form.notes}
            placeholder="Why you took it, how you felt, what you'd do differently"
            onChange={(event) => {
              set("notes", event.target.value);
            }}
          />
        </label>
      </div>
      {error ? (
        <p role="alert" className="m-0 mt-4 text-sm text-destructive-text">
          {error}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {saving ? "Saving…" : "Save trade"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-11 rounded-lg border border-border px-5 text-sm font-semibold text-foreground"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * The trade journal (free tools, QA review 1 D4): every trade the learner
 * writes down, saved to their account, with their win rate and how often
 * they followed their plan.
 */
export function TradeJournal() {
  const [items, setItems] = useState<TradeJournalEntry[]>([]);
  const [summary, setSummary] = useState<TradeJournalSummary | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [editor, setEditor] = useState<{ entry: TradeJournalEntry | null } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);

  const reload = useCallback(() => {
    listJournal(null)
      .then((response) => {
        setItems(response.data.items);
        setSummary(response.data.summary);
        setNextCursor(response.data.nextCursor);
        setState("ready");
      })
      .catch(() => {
        setState("error");
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const loadMore = () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    listJournal(nextCursor)
      .then((response) => {
        setItems((current) => [...current, ...response.data.items]);
        setNextCursor(response.data.nextCursor);
      })
      .catch(() => undefined)
      .finally(() => {
        setLoadingMore(false);
      });
  };

  const remove = (entryId: string) => {
    deleteJournalEntry(entryId)
      .then(() => {
        setConfirmingDelete(null);
        reload();
      })
      .catch(() => undefined);
  };

  if (state === "loading") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading your journal…
      </p>
    );
  }
  if (state === "error") {
    return (
      <div role="alert" className="rounded-2xl border border-border bg-card p-6 text-sm">
        <p className="m-0 text-foreground">Your journal didn't load.</p>
        <button
          type="button"
          onClick={() => {
            setState("loading");
            reload();
          }}
          className="mt-3 text-sm font-semibold text-primary"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {summary && summary.trades > 0 ? (
        <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Trades", String(summary.trades)],
            ["Win rate", percent(summary.winRate)],
            ["Net profit or loss", money(summary.netProfitLoss, true)],
            ["Followed the plan", percent(summary.planFollowedRate)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-border bg-card p-4">
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd
                className={`m-0 mt-1 text-xl font-extrabold ${
                  label === "Net profit or loss" && summary.netProfitLoss < 0
                    ? "text-destructive-text"
                    : label === "Net profit or loss" && summary.netProfitLoss > 0
                      ? "text-success-text"
                      : "text-foreground"
                }`}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {editor ? (
        <EntryForm
          key={editor.entry?.id ?? "new"}
          initial={editor.entry ? formFromEntry(editor.entry) : emptyForm()}
          editing={editor.entry}
          onCancel={() => {
            setEditor(null);
          }}
          onSaved={() => {
            setEditor(null);
            reload();
          }}
        />
      ) : (
        <div>
          <button
            type="button"
            onClick={() => {
              setEditor({ entry: null });
            }}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add a trade
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center">
          <p className="m-0 font-bold text-foreground">No trades yet</p>
          <p className="m-0 mt-2 text-sm text-muted-foreground">
            Write down your next trade: the market, the result and whether you followed your plan.
            Patterns show up after a few weeks.
          </p>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Your trades">
          {items.map((entry) => (
            <li key={entry.id} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1">
                  <p className="m-0 flex flex-wrap items-center gap-2 text-base font-bold text-foreground">
                    {entry.instrument}
                    <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                      {entry.direction === "long" ? "Long" : "Short"}
                    </span>
                  </p>
                  <p className="m-0 mt-1 text-xs text-muted-foreground">
                    {formatDate(`${entry.tradedOn}T12:00:00Z`, {
                      dateStyle: "medium",
                      timeZone: "UTC",
                    })}
                    {entry.setup ? ` · ${entry.setup}` : ""}
                    {entry.followedPlan === true
                      ? " · Followed the plan"
                      : entry.followedPlan === false
                        ? " · Broke the plan"
                        : ""}
                  </p>
                </div>
                {entry.profitLoss !== null ? (
                  <p
                    className={`m-0 text-base font-extrabold ${
                      entry.profitLoss > 0
                        ? "text-success-text"
                        : entry.profitLoss < 0
                          ? "text-destructive-text"
                          : "text-foreground"
                    }`}
                  >
                    {money(entry.profitLoss, true)}
                  </p>
                ) : null}
              </div>
              {entry.notes ? (
                <p className="m-0 mt-3 whitespace-pre-line text-sm text-foreground">
                  {entry.notes}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                {confirmingDelete === entry.id ? (
                  <>
                    <span className="text-foreground">Delete this trade?</span>
                    <button
                      type="button"
                      onClick={() => {
                        remove(entry.id);
                      }}
                      className="font-semibold text-destructive-text"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmingDelete(null);
                      }}
                      className="font-semibold text-muted-foreground"
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditor({ entry });
                      }}
                      className="inline-flex items-center gap-1.5 font-semibold text-primary"
                      aria-label={`Edit the ${entry.instrument} trade`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmingDelete(entry.id);
                      }}
                      className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground"
                      aria-label={`Delete the ${entry.instrument} trade`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      Delete
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {nextCursor ? (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="self-center rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60"
        >
          {loadingMore ? "Loading…" : "Show older trades"}
        </button>
      ) : null}
    </div>
  );
}
