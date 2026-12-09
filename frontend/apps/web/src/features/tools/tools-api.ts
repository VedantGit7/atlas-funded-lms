import type {
  Habit,
  TradeJournalEntry,
  TradeJournalSummary,
} from "@atlas/contracts/trading-tools/trading-tools.schemas";
import { clientApi } from "../../lib/client-api";

export type { Habit, TradeJournalEntry, TradeJournalSummary };

/** What the journal form sends: a whole trade. */
export type TradeJournalInput = {
  tradedOn: string;
  instrument: string;
  direction: "long" | "short";
  entryPrice: number | null;
  exitPrice: number | null;
  quantity: number | null;
  profitLoss: number | null;
  setup: string | null;
  notes: string | null;
  followedPlan: boolean | null;
};

type JournalPage = {
  data: { items: TradeJournalEntry[]; summary: TradeJournalSummary; nextCursor: string | null };
};

const JOURNAL = "/api/v1/me/trade-journal";
const HABITS = "/api/v1/me/habits";

export function listJournal(cursor: string | null) {
  const query = new URLSearchParams({ limit: "50" });
  if (cursor) query.set("cursor", cursor);
  return clientApi.get<JournalPage>(`${JOURNAL}?${query.toString()}`);
}

export function addJournalEntry(input: TradeJournalInput) {
  return clientApi.post<{ data: TradeJournalEntry }>(JOURNAL, input, "trade-journal-add", {
    successMessage: "Trade saved",
  });
}

export function updateJournalEntry(id: string, input: TradeJournalInput) {
  return clientApi.put<{ data: TradeJournalEntry }>(
    `${JOURNAL}/${encodeURIComponent(id)}`,
    input,
    "trade-journal-update",
    { successMessage: "Trade saved" },
  );
}

export function deleteJournalEntry(id: string) {
  return clientApi.delete<unknown>(
    `${JOURNAL}/${encodeURIComponent(id)}`,
    "trade-journal-delete",
    undefined,
    { successMessage: "Trade deleted" },
  );
}

export function listHabits() {
  return clientApi.get<{ data: { items: Habit[]; maxHabits: number } }>(HABITS);
}

export function addHabit(name: string) {
  return clientApi.post<{ data: Habit }>(HABITS, { name }, "habit-add", {
    successMessage: "Habit added",
  });
}

export function renameHabit(id: string, name: string) {
  return clientApi.patch<{ data: Habit }>(
    `/api/v1/me/habits/${encodeURIComponent(id)}`,
    { name },
    "habit-rename",
    { successMessage: "Habit renamed" },
  );
}

export function setHabitDay(id: string, date: string, checked: boolean) {
  return clientApi.put<{ data: Habit }>(
    `/api/v1/me/habits/${encodeURIComponent(id)}/check-ins`,
    { date, checked },
    "habit-check-in",
    // A tick shows on the grid itself; a toast for each would be noise.
    { silent: true },
  );
}

export function deleteHabit(id: string) {
  return clientApi.delete<unknown>(
    `/api/v1/me/habits/${encodeURIComponent(id)}`,
    "habit-delete",
    undefined,
    {
      successMessage: "Habit removed",
    },
  );
}
