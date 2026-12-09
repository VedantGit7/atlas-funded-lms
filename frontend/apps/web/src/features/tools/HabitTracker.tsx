"use client";

import { useCallback, useEffect, useState, type SyntheticEvent } from "react";
import { Check, Flame, Pencil, Plus, Trash2 } from "lucide-react";
import { ClientApiError } from "../../lib/client-api";
import { formatDate } from "../../lib/format/academy-format";
import { currentStreak, daysTickedIn, localDay, recentDays, SUGGESTED_HABITS } from "./habit-model";
import {
  addHabit,
  deleteHabit,
  listHabits,
  renameHabit,
  setHabitDay,
  type Habit,
} from "./tools-api";

const inputClass =
  "h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25";

function dayLabel(day: string, style: "short" | "long"): string {
  return formatDate(
    `${day}T12:00:00Z`,
    style === "short"
      ? { weekday: "narrow", timeZone: "UTC" }
      : { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" },
  );
}

function HabitRow({
  habit,
  days,
  today,
  onChanged,
  onRemoved,
}: {
  habit: Habit;
  days: string[];
  today: string;
  onChanged: (habit: Habit) => void;
  onRemoved: (habitId: string) => void;
}) {
  const [busyDay, setBusyDay] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(habit.name);
  const [confirming, setConfirming] = useState(false);
  const checked = new Set(habit.checkedOn);
  const streak = currentStreak(habit.checkedOn, today);

  const toggle = (day: string) => {
    setBusyDay(day);
    setHabitDay(habit.id, day, !checked.has(day))
      .then((response) => {
        onChanged(response.data);
      })
      .catch(() => undefined)
      .finally(() => {
        setBusyDay(null);
      });
  };

  const saveName = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed === habit.name) {
      setRenaming(false);
      setName(habit.name);
      return;
    }
    renameHabit(habit.id, trimmed)
      .then((response) => {
        onChanged(response.data);
        setRenaming(false);
      })
      .catch(() => undefined);
  };

  return (
    <li className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-56">
          {renaming ? (
            <form onSubmit={saveName} className="flex gap-2">
              <label className="sr-only" htmlFor={`rename-${habit.id}`}>
                Habit name
              </label>
              <input
                id={`rename-${habit.id}`}
                className={inputClass}
                value={name}
                maxLength={60}
                autoFocus
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
              <button
                type="submit"
                className="h-11 shrink-0 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground"
              >
                Save
              </button>
            </form>
          ) : (
            <p className="m-0 text-base font-bold text-foreground">{habit.name}</p>
          )}
          <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Flame className={`h-3.5 w-3.5 ${streak > 0 ? "text-warning" : ""}`} aria-hidden />
              {streak === 0 ? "No streak yet" : `${String(streak)}-day streak`}
            </span>
            <span>{String(daysTickedIn(habit.checkedOn, today, 30))} of the last 30 days</span>
          </p>
        </div>
        <div role="group" aria-label={`${habit.name}: the last 7 days`} className="flex gap-1.5">
          {days.map((day) => {
            const done = checked.has(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={done}
                aria-label={`${dayLabel(day, "long")}${day === today ? " (today)" : ""}`}
                disabled={busyDay !== null}
                onClick={() => {
                  toggle(day);
                }}
                className={`flex h-11 w-9 flex-col items-center justify-center rounded-lg border text-[11px] font-semibold transition-colors motion-reduce:transition-none disabled:cursor-wait ${
                  done
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:border-primary/60"
                } ${day === today ? "ring-2 ring-primary/30 ring-offset-1 ring-offset-card" : ""}`}
              >
                <span aria-hidden>{dayLabel(day, "short")}</span>
                {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <span aria-hidden>·</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        {confirming ? (
          <>
            <span className="text-foreground">Remove this habit and its history?</span>
            <button
              type="button"
              onClick={() => {
                deleteHabit(habit.id)
                  .then(() => {
                    onRemoved(habit.id);
                  })
                  .catch(() => undefined);
              }}
              className="font-semibold text-destructive-text"
            >
              Remove
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
              }}
              className="font-semibold text-muted-foreground"
            >
              Keep
            </button>
          </>
        ) : (
          <>
            {renaming ? null : (
              <button
                type="button"
                onClick={() => {
                  setRenaming(true);
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-primary"
                aria-label={`Rename ${habit.name}`}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden />
                Rename
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setConfirming(true);
              }}
              className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground"
              aria-label={`Remove ${habit.name}`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              Remove
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/**
 * The habit tracker (free tools, QA review 1 D4): the learner's own trading
 * habits, ticked day by day, saved to their account.
 */
export function HabitTracker() {
  const [habits, setHabits] = useState<Habit[]>([]);
  const [maxHabits, setMaxHabits] = useState(12);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [newName, setNewName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Worked out in the browser so "today" is the learner's own day.
  const [today, setToday] = useState(() => localDay());

  const reload = useCallback(() => {
    listHabits()
      .then((response) => {
        setHabits(response.data.items);
        setMaxHabits(response.data.maxHabits);
        setState("ready");
      })
      .catch(() => {
        setState("error");
      });
  }, []);

  useEffect(() => {
    reload();
    const timer = window.setInterval(() => {
      setToday(localDay());
    }, 60_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [reload]);

  const add = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) {
      setAddError("Name the habit, like “Set a stop loss on every trade”.");
      return;
    }
    setAdding(true);
    setAddError(null);
    addHabit(trimmed)
      .then((response) => {
        setHabits((current) => [...current, response.data]);
        setNewName("");
      })
      .catch((error: unknown) => {
        setAddError(
          error instanceof ClientApiError ? error.message : "That didn't save. Try again.",
        );
      })
      .finally(() => {
        setAdding(false);
      });
  };

  if (state === "loading") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading your habits…
      </p>
    );
  }
  if (state === "error") {
    return (
      <div role="alert" className="rounded-2xl border border-border bg-card p-6 text-sm">
        <p className="m-0 text-foreground">Your habits didn't load.</p>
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

  const days = recentDays(today, 7);
  const tracked = new Set(habits.map((habit) => habit.name.toLowerCase()));
  const suggestions = SUGGESTED_HABITS.filter((name) => !tracked.has(name.toLowerCase()));
  const full = habits.length >= maxHabits;

  return (
    <div className="flex flex-col gap-6">
      {habits.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
          <p className="m-0 font-bold text-foreground">Pick the habits you want to build</p>
          <p className="m-0 mt-2 text-sm text-muted-foreground">
            Tick each one on the days you keep it. Start with two or three.
          </p>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Your habits">
          {habits.map((habit) => (
            <HabitRow
              key={habit.id}
              habit={habit}
              days={days}
              today={today}
              onChanged={(updated) => {
                setHabits((current) =>
                  current.map((item) => (item.id === updated.id ? updated : item)),
                );
              }}
              onRemoved={(habitId) => {
                setHabits((current) => current.filter((item) => item.id !== habitId));
              }}
            />
          ))}
        </ul>
      )}

      {full ? (
        <p className="m-0 text-sm text-muted-foreground">
          You're tracking {String(maxHabits)} habits, the most at once. Remove one to add another.
        </p>
      ) : (
        <div className="rounded-2xl border border-border bg-card p-5">
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              add(newName);
            }}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium text-foreground">
              Add a habit
              <input
                className={inputClass}
                value={newName}
                maxLength={60}
                placeholder="Set a stop loss on every trade"
                onChange={(event) => {
                  setNewName(event.target.value);
                }}
              />
            </label>
            <button
              type="submit"
              disabled={adding}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add
            </button>
          </form>
          {addError ? (
            <p role="alert" className="m-0 mt-2 text-sm text-destructive-text">
              {addError}
            </p>
          ) : null}
          {suggestions.length > 0 ? (
            <div className="mt-4">
              <p className="m-0 text-xs font-medium text-muted-foreground">
                Habits funded traders keep:
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {suggestions.map((name) => (
                  <button
                    key={name}
                    type="button"
                    disabled={adding}
                    onClick={() => {
                      add(name);
                    }}
                    className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:border-primary disabled:opacity-60"
                  >
                    + {name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
