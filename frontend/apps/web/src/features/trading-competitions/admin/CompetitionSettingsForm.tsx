"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2, Wand2 } from "lucide-react";
import {
  COMPETITION_TEMPLATES,
  COMPETITION_TEMPLATE_KEYS,
  LEADERBOARD_COLUMN_VALUES,
  RANKING_METHOD_VALUES,
  SCENARIO_KIND_VALUES,
  TIE_BREAK_VALUES,
  competitionSettingsSchema,
  settingsFromTemplate,
  suggestedScenarios,
} from "@atlas/contracts/trading-competitions/trading-competitions.schemas";
import { ClientApiError } from "../../../lib/client-api";
import { formatNumber } from "../../../lib/format/academy-format";
import {
  alertErrorClassName,
  alertInfoClassName,
  iconButtonClassName,
  outlineButtonClassName,
  primaryButtonClassName,
} from "../../gamification/gamification-admin-shared";
import { createCompetition, updateCompetition } from "../competition-api";
import {
  AWARD_LABELS,
  LOSS_ACTION_LABELS,
  RANKING_EXPLAINERS,
  RANKING_LABELS,
  SCENARIO_LABELS,
  TIE_BREAK_LABELS,
} from "../competition-format";
import type { AwardKey, CompetitionSettings, CompetitionTemplateKey } from "../competition-types";
import {
  LimitField,
  NumberField,
  Section,
  Segmented,
  Select,
  TextField,
  Toggle,
  hintClassName,
} from "./settings-fields";
import { TeamsSection } from "./TeamsSection";

type Option = { id: string; name: string };

export type SettingsFormOptions = {
  certificateTemplates: Option[];
  badges: Option[];
  courses: Option[];
  plans: Option[];
  defaultCurrency: string;
};

type Status = "draft" | "scheduled" | "live" | "review" | "final" | "cancelled";

const SECTIONS = [
  ["basics", "Basics"],
  ["entry", "Entry"],
  ["dates", "Dates and hours"],
  ["market", "Market"],
  ["rules", "Trading rules"],
  ["qualification", "Qualification"],
  ["ranking", "Ranking and leaderboard"],
  ["teams", "Teams"],
  ["awards", "Recognition"],
  ["learning", "Learning"],
] as const;

const COLUMN_LABELS: Record<(typeof LEADERBOARD_COLUMN_VALUES)[number], string> = {
  rank: "Place",
  nickname: "Trader name",
  score: "Score",
  return_percent: "Return",
  drawdown: "Drawdown",
  trades: "Trades",
  win_rate: "Win rate",
  rule_status: "Status",
  avg_win: "Average win",
  avg_loss: "Average loss",
  avg_hold: "Average time in a trade",
  win_streak: "Longest winning run",
  loss_streak: "Longest losing run",
  best_trade: "Best trade",
};

const AWARD_KEYS = Object.keys(AWARD_LABELS) as AwardKey[];

const TEMPLATE_NOTES: Record<CompetitionTemplateKey, string> = {
  beginner: "A week, low leverage, a stop loss on every trade and gentle limits.",
  prop_firm: "Daily and overall loss limits, consistency rules and minimum trading days.",
  classroom: "A short competition for one class, with a rules quiz and mentor reviews.",
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/* Dates -------------------------------------------------------------------- */

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function minuteToTime(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function timeToMinute(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Roughly how many minutes the market is open, for sizing the scenario plan. */
function marketTimeLabel(minutes: number): string {
  if (minutes < 90) {
    const rounded = Math.max(0, Math.round(minutes));
    return `${formatNumber(rounded)} minute${rounded === 1 ? "" : "s"}`;
  }
  const hours = Math.round(minutes / 60);
  return `${formatNumber(hours)} hours`;
}

export function marketMinutes(settings: CompetitionSettings): number {
  const start = Date.parse(settings.startsAt);
  const end = Date.parse(settings.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  const hours = settings.marketHours;
  if (hours.mode === "always") return Math.floor((end - start) / 60_000);
  let minutes = 0;
  const dayMs = 86_400_000;
  for (let day = Math.floor(start / dayMs) - 1; day * dayMs < end; day += 1) {
    const weekday = new Date(day * dayMs).getUTCDay();
    if (hours.weekdays.length > 0 && !hours.weekdays.includes(weekday)) continue;
    const open = day * dayMs + hours.startMinuteUtc * 60_000;
    const close = open + hours.lengthMinutes * 60_000;
    const overlap = Math.min(close, end) - Math.max(open, start);
    if (overlap > 0) minutes += Math.floor(overlap / 60_000);
  }
  return minutes;
}

function nextMondayMorning(): string {
  const date = new Date();
  date.setDate(date.getDate() + ((8 - date.getDay()) % 7 || 7));
  date.setHours(9, 0, 0, 0);
  return date.toISOString();
}

function fromTemplate(key: CompetitionTemplateKey, currency: string): CompetitionSettings {
  const input = settingsFromTemplate(key, {
    title: "Gold trading competition",
    startsAt: nextMondayMorning(),
  });
  const parsed = competitionSettingsSchema.safeParse(input);
  if (!parsed.success) throw new Error("Template settings are invalid.");
  return { ...parsed.data, currency: parsed.data.currency ?? currency };
}

/* Form --------------------------------------------------------------------- */

function issuesFrom(settings: CompetitionSettings): string[] {
  const result = competitionSettingsSchema.safeParse(settings);
  if (result.success) return [];
  return result.error.issues.map((issue) => {
    const section = String(issue.path[0] ?? "");
    const where = SECTIONS.find(([id]) => id === section)?.[1];
    return where ? `${where}: ${issue.message}` : issue.message;
  });
}

export function CompetitionSettingsForm({
  mode,
  competitionId,
  status = "draft",
  participants = 0,
  initial,
  options,
}: {
  mode: "create" | "edit";
  competitionId?: string;
  status?: Status;
  participants?: number;
  initial?: CompetitionSettings;
  options: SettingsFormOptions;
}) {
  const router = useRouter();
  const [template, setTemplate] = useState<CompetitionTemplateKey | null>(
    initial ? null : "beginner",
  );
  const [settings, setSettings] = useState<CompetitionSettings>(
    () => initial ?? fromTemplate("beginner", options.defaultCurrency),
  );
  const [issues, setIssues] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // While it runs or is in review only the wording, recognition and leaderboard display can change.
  const limited = status === "live" || status === "review";
  const entryLocked = participants > 0;
  const totalMinutes = useMemo(() => marketMinutes(settings), [settings]);
  const planMinutes = settings.market.scenarios.reduce(
    (sum, scenario) => sum + scenario.minutes,
    0,
  );

  const patch = <K extends keyof CompetitionSettings>(key: K, value: CompetitionSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };
  const patchIn = <
    K extends "rules" | "market" | "qualification" | "leaderboard" | "awards" | "learning",
  >(
    key: K,
    value: Partial<CompetitionSettings[K]>,
  ) => {
    setSettings((current) => ({ ...current, [key]: { ...current[key], ...value } }));
  };

  const chooseTemplate = (key: CompetitionTemplateKey) => {
    setTemplate(key);
    const next = fromTemplate(key, options.defaultCurrency);
    setSettings((current) => ({
      ...next,
      title: current.title,
      summary: current.summary,
      description: current.description,
      coverImageUrl: current.coverImageUrl,
      entryType: current.entryType,
      priceCents: current.priceCents,
      currency: current.currency,
      includedCourseIds: current.includedCourseIds,
      includedPlanIds: current.includedPlanIds,
    }));
  };

  const save = async () => {
    setSaveError(null);
    const found = issuesFrom(settings);
    setIssues(found);
    if (found.length > 0) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setSaving(true);
    try {
      if (mode === "create") {
        const created = await createCompetition(settings);
        router.push(`/admin/trading-competitions/${created.data.id}`);
      } else if (competitionId) {
        await updateCompetition(competitionId, settings);
        router.push(`/admin/trading-competitions/${competitionId}`);
      }
      router.refresh();
    } catch (error) {
      setSaveError(
        error instanceof ClientApiError ? error.message : "That didn't save. Try again.",
      );
      setSaving(false);
    }
  };

  const { rules, market, qualification, leaderboard, awards, learning } = settings;
  const savedTeamKeys = useMemo(
    () => new Set(initial?.teams.enabled ? initial.teams.list.map((team) => team.key) : []),
    [initial],
  );
  const badgeOptions = [
    { value: "", label: "No badge" },
    ...options.badges.map((b) => ({ value: b.id, label: b.name })),
  ];
  const templateOptions = [
    { value: "", label: "No certificate" },
    ...options.certificateTemplates.map((t) => ({ value: t.id, label: t.name })),
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
      <nav aria-label="Settings sections" className="hidden lg:block">
        <ul className="sticky top-6 m-0 flex list-none flex-col gap-0.5 p-0">
          {SECTIONS.map(([id, label]) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className="block rounded-lg px-3 py-2 text-sm font-medium text-[var(--admin-on-surface-variant)] hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-on-surface)]"
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex min-w-0 flex-col gap-6">
        {issues.length > 0 ? (
          <div role="alert" className={alertErrorClassName}>
            <p className="m-0 font-semibold">Fix these before saving:</p>
            <ul className="m-0 mt-1 list-disc pl-5">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {limited ? (
          <p className={alertInfoClassName}>
            This competition is running, so its rules, dates and market are locked. You can still
            change its wording, recognition, team names and how the leaderboard looks.
          </p>
        ) : null}

        {mode === "create" ? (
          <section aria-labelledby="template-title" className="flex flex-col gap-3">
            <h2
              id="template-title"
              className="m-0 text-base font-semibold text-[var(--admin-on-surface)]"
            >
              Start from a template
            </h2>
            <p className={`m-0 ${hintClassName}`}>
              Templates only fill in suggested values. Every setting below is yours to change.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              {COMPETITION_TEMPLATE_KEYS.map((key) => {
                const active = template === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      chooseTemplate(key);
                    }}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      active
                        ? "border-[var(--admin-primary)] bg-[color-mix(in_srgb,var(--admin-primary)_8%,var(--admin-surface))]"
                        : "border-[var(--admin-border)] bg-[var(--admin-surface)] hover:border-[var(--admin-outline)]"
                    }`}
                  >
                    <span className="block text-sm font-semibold text-[var(--admin-on-surface)]">
                      {COMPETITION_TEMPLATES[key].label}
                    </span>
                    <span className={`mt-1 block ${hintClassName}`}>{TEMPLATE_NOTES[key]}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        <Section
          id="basics"
          title="Basics"
          description="What learners see on the competition page."
        >
          <TextField
            label="Title"
            value={settings.title}
            maxLength={120}
            wide
            onChange={(value) => {
              patch("title", value);
            }}
          />
          <TextField
            label="Short summary"
            value={settings.summary ?? ""}
            maxLength={500}
            wide
            hint="One or two sentences for the competition card."
            onChange={(value) => {
              patch("summary", value || null);
            }}
          />
          <TextField
            label="Description"
            value={settings.description ?? ""}
            multiline
            wide
            maxLength={20_000}
            hint="Markdown works: headings, lists, bold and links."
            onChange={(value) => {
              patch("description", value || null);
            }}
          />
          <TextField
            label="Cover image link"
            type="url"
            value={settings.coverImageUrl ?? ""}
            wide
            placeholder="https://"
            onChange={(value) => {
              patch("coverImageUrl", value.trim() || null);
            }}
          />
        </Section>

        <Section id="entry" title="Entry" description="Who can join and what it costs.">
          <Segmented
            label="Entry"
            wide
            value={settings.entryType}
            disabled={limited || entryLocked}
            options={[
              { value: "free", label: "Free" },
              { value: "included", label: "Included with a course or plan" },
              { value: "paid", label: "Paid" },
            ]}
            onChange={(value) => {
              setSettings((current) => ({
                ...current,
                entryType: value,
                priceCents: value === "paid" ? (current.priceCents ?? 49_900) : null,
                currency:
                  value === "paid"
                    ? (current.currency ?? options.defaultCurrency)
                    : current.currency,
              }));
            }}
          />
          {entryLocked && !limited ? (
            <p className={`m-0 sm:col-span-2 ${hintClassName}`}>
              Learners have joined, so the entry type can no longer change.
            </p>
          ) : null}
          {settings.entryType === "paid" ? (
            <>
              <NumberField
                label="Price"
                value={settings.priceCents === null ? null : settings.priceCents / 100}
                disabled={limited}
                hint="Tax from your learner billing settings is added at checkout."
                onChange={(value) => {
                  patch("priceCents", value === null ? null : Math.round(value * 100));
                }}
              />
              <TextField
                label="Currency"
                value={settings.currency ?? ""}
                maxLength={3}
                disabled={limited}
                hint="Three letters, like INR or USD."
                onChange={(value) => {
                  patch("currency", value.toUpperCase() || null);
                }}
              />
              <TextField
                label="Refund policy"
                multiline
                wide
                value={settings.refundPolicy ?? ""}
                maxLength={4000}
                hint="Shown before learners pay. Refunds are never sent automatically: paid entries that can't be used are marked for refund on the payments screen."
                onChange={(value) => {
                  patch("refundPolicy", value || null);
                }}
              />
            </>
          ) : null}
          {settings.entryType === "included" ? (
            <>
              <CheckList
                label="Courses that include it"
                items={options.courses}
                selected={settings.includedCourseIds}
                disabled={limited}
                empty="No courses yet."
                onChange={(ids) => {
                  patch("includedCourseIds", ids);
                }}
              />
              <CheckList
                label="Plans that include it"
                items={options.plans}
                selected={settings.includedPlanIds}
                disabled={limited}
                empty="No subscription plans yet."
                onChange={(ids) => {
                  patch("includedPlanIds", ids);
                }}
              />
            </>
          ) : null}
          <LimitField
            label="Limit the number of traders"
            value={settings.maxParticipants}
            fallback={100}
            disabled={limited}
            onChange={(value) => {
              patch("maxParticipants", value);
            }}
          />
          <NumberField
            label="Minimum age"
            value={settings.minAge}
            disabled={limited}
            step="1"
            onChange={(value) => {
              patch("minAge", value ?? 18);
            }}
          />
        </Section>

        <Section
          id="dates"
          title="Dates and hours"
          description={`Times are in this device's time zone (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`}
        >
          <TextField
            label="Starts"
            type="datetime-local"
            value={toLocalInput(settings.startsAt)}
            disabled={limited}
            onChange={(value) => {
              const iso = fromLocalInput(value);
              if (iso) patch("startsAt", iso);
            }}
          />
          <TextField
            label="Ends"
            type="datetime-local"
            value={toLocalInput(settings.endsAt)}
            disabled={limited}
            hint="At most 62 days after the start."
            onChange={(value) => {
              const iso = fromLocalInput(value);
              if (iso) patch("endsAt", iso);
            }}
          />
          <TextField
            label="Registration opens (optional)"
            type="datetime-local"
            value={toLocalInput(settings.registrationOpensAt)}
            disabled={limited}
            hint="Leave empty to open as soon as it's published."
            onChange={(value) => {
              patch("registrationOpensAt", fromLocalInput(value));
            }}
          />
          <TextField
            label="Registration closes (optional)"
            type="datetime-local"
            value={toLocalInput(settings.registrationClosesAt)}
            disabled={limited}
            hint="Leave empty to keep it open until the end."
            onChange={(value) => {
              patch("registrationClosesAt", fromLocalInput(value));
            }}
          />
          <Toggle
            label="Allow joining after it starts"
            checked={settings.lateJoining}
            disabled={limited}
            onChange={(checked) => {
              patch("lateJoining", checked);
            }}
          />
          <Segmented
            label="Market hours"
            wide
            value={settings.marketHours.mode}
            disabled={limited}
            options={[
              { value: "always", label: "Open the whole time" },
              { value: "sessions", label: "Daily sessions" },
            ]}
            onChange={(value) => {
              patch(
                "marketHours",
                value === "always"
                  ? { mode: "always" }
                  : {
                      mode: "sessions",
                      startMinuteUtc: 13 * 60,
                      lengthMinutes: 240,
                      weekdays: [1, 2, 3, 4, 5],
                    },
              );
            }}
          />
          {settings.marketHours.mode === "sessions" ? (
            <SessionFields
              hours={settings.marketHours}
              disabled={limited}
              onChange={(hours) => {
                patch("marketHours", hours);
              }}
            />
          ) : null}
          <p className={`m-0 sm:col-span-2 ${hintClassName}`}>
            About {marketTimeLabel(totalMinutes)} of market time.
          </p>
        </Section>

        <Section
          id="market"
          title="Market"
          description="The simulated gold market. Prices come from a secret seed and your scenario plan, so nobody can know them in advance."
        >
          <NumberField
            label="Starting price"
            value={market.startPrice}
            disabled={limited}
            suffix="USD"
            onChange={(value) => {
              patchIn("market", { startPrice: value ?? 0 });
            }}
          />
          <NumberField
            label="Daily volatility"
            value={market.dailyVolatilityPercent}
            disabled={limited}
            suffix="%"
            hint="How far the price moves on a typical day. Real gold is around 1%."
            onChange={(value) => {
              patchIn("market", { dailyVolatilityPercent: value ?? 0 });
            }}
          />
          <NumberField
            label="Spread"
            value={market.spread}
            disabled={limited}
            suffix="USD"
            hint="The gap between the buy and sell price."
            onChange={(value) => {
              patchIn("market", { spread: value ?? 0 });
            }}
          />
          <ScenarioPlan
            scenarios={market.scenarios}
            totalMinutes={totalMinutes}
            planMinutes={planMinutes}
            disabled={limited}
            onChange={(scenarios) => {
              patchIn("market", { scenarios });
            }}
          />
        </Section>

        <Section
          id="rules"
          title="Trading rules"
          description="Switch on only the rules you want. Learners see them in plain words before they join."
        >
          <NumberField
            label="Starting balance (virtual)"
            value={rules.startingBalance}
            disabled={limited}
            suffix="USD"
            onChange={(value) => {
              patchIn("rules", { startingBalance: value ?? 0 });
            }}
          />
          <NumberField
            label="Leverage"
            value={rules.leverage}
            disabled={limited}
            step="1"
            hint="10 means 1:10."
            onChange={(value) => {
              patchIn("rules", { leverage: value ?? 1 });
            }}
          />
          <NumberField
            label="Commission per lot"
            value={rules.commissionPerLot}
            disabled={limited}
            suffix="USD"
            onChange={(value) => {
              patchIn("rules", { commissionPerLot: value ?? 0 });
            }}
          />
          <NumberField
            label="Margin stop-out level"
            value={rules.stopOutLevelPercent}
            disabled={limited}
            suffix="%"
            hint="Trades close when equity falls to this share of the margin in use."
            onChange={(value) => {
              patchIn("rules", { stopOutLevelPercent: value ?? 50 });
            }}
          />
          <LimitField
            label="Maximum risk per trade"
            value={rules.maxRiskPerTradePercent}
            fallback={2}
            suffix="%"
            disabled={limited}
            hint="Measured to the stop loss, so a stop loss becomes required."
            onChange={(value) => {
              patchIn("rules", { maxRiskPerTradePercent: value });
            }}
          />
          <LimitField
            label="Maximum lots per trade"
            value={rules.maxLotsPerTrade}
            fallback={1}
            disabled={limited}
            onChange={(value) => {
              patchIn("rules", { maxLotsPerTrade: value });
            }}
          />
          <LimitField
            label="Maximum lots open at once"
            value={rules.maxTotalLots}
            fallback={2}
            disabled={limited}
            onChange={(value) => {
              patchIn("rules", { maxTotalLots: value });
            }}
          />
          <LimitField
            label="Maximum open trades"
            value={rules.maxOpenPositions}
            fallback={5}
            disabled={limited}
            onChange={(value) => {
              patchIn("rules", { maxOpenPositions: value });
            }}
          />
          <LimitField
            label="Maximum trades a day"
            value={rules.maxTradesPerDay}
            fallback={20}
            disabled={limited}
            onChange={(value) => {
              patchIn("rules", { maxTradesPerDay: value });
            }}
          />
          <LimitField
            label="Maximum orders a minute"
            value={rules.maxOrdersPerMinute}
            fallback={10}
            disabled={limited}
            onChange={(value) => {
              patchIn("rules", { maxOrdersPerMinute: value });
            }}
          />
          <LimitField
            label="Minimum time in a trade"
            value={rules.minHoldSeconds}
            fallback={60}
            suffix="sec"
            disabled={limited}
            onChange={(value) => {
              patchIn("rules", { minHoldSeconds: value });
            }}
          />
          <div className="flex flex-col gap-3">
            <Toggle
              label="Stop loss required"
              checked={rules.stopLossRequired}
              disabled={limited}
              onChange={(checked) => {
                patchIn("rules", { stopLossRequired: checked });
              }}
            />
            <Toggle
              label="Take profit required"
              checked={rules.takeProfitRequired}
              disabled={limited}
              onChange={(checked) => {
                patchIn("rules", { takeProfitRequired: checked });
              }}
            />
            <Toggle
              label="Allow hedging"
              hint="Buying and selling at the same time."
              checked={rules.allowHedging}
              disabled={limited}
              onChange={(checked) => {
                patchIn("rules", { allowHedging: checked });
              }}
            />
            <Toggle
              label="Keep trades open through breaks"
              checked={rules.holdThroughBreaks}
              disabled={limited}
              onChange={(checked) => {
                patchIn("rules", { holdThroughBreaks: checked });
              }}
            />
            <Toggle
              label="A reason is required for every trade"
              checked={rules.noteRequired}
              disabled={limited}
              onChange={(checked) => {
                patchIn("rules", { noteRequired: checked });
              }}
            />
          </div>
          <div className="flex flex-col gap-3">
            <LimitField
              label="Daily loss limit"
              value={rules.dailyLossPercent}
              fallback={5}
              suffix="%"
              disabled={limited}
              onChange={(value) => {
                patchIn("rules", { dailyLossPercent: value });
              }}
            />
            {rules.dailyLossPercent !== null ? (
              <Select
                label="When the daily limit is reached"
                value={rules.dailyLossAction}
                disabled={limited}
                options={Object.entries(LOSS_ACTION_LABELS).map(([value, label]) => ({
                  value,
                  label,
                }))}
                onChange={(value) => {
                  patchIn("rules", {
                    dailyLossAction: value as CompetitionSettings["rules"]["dailyLossAction"],
                  });
                }}
              />
            ) : null}
          </div>
          <div className="flex flex-col gap-3 sm:col-span-2">
            <LimitField
              label="Overall loss limit"
              value={rules.overallLossPercent}
              fallback={10}
              suffix="%"
              disabled={limited}
              onChange={(value) => {
                patchIn("rules", { overallLossPercent: value });
              }}
            />
            {rules.overallLossPercent !== null ? (
              <div className="grid gap-5 sm:grid-cols-2">
                <Segmented
                  label="Measured from"
                  value={rules.overallLossMode}
                  disabled={limited}
                  options={[
                    { value: "static", label: "Starting balance" },
                    { value: "trailing", label: "Highest equity (trailing)" },
                  ]}
                  onChange={(value) => {
                    patchIn("rules", { overallLossMode: value });
                  }}
                />
                <Select
                  label="When the overall limit is reached"
                  value={rules.overallLossAction}
                  disabled={limited}
                  options={Object.entries(LOSS_ACTION_LABELS).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                  onChange={(value) => {
                    patchIn("rules", {
                      overallLossAction: value as CompetitionSettings["rules"]["overallLossAction"],
                    });
                  }}
                />
              </div>
            ) : null}
          </div>
        </Section>

        <Section
          id="qualification"
          title="Qualification"
          description="What a trader must do to appear in the final ranking."
        >
          <LimitField
            label="Minimum trading days"
            value={qualification.minTradingDays}
            fallback={3}
            disabled={limited}
            onChange={(value) => {
              patchIn("qualification", { minTradingDays: value });
            }}
          />
          <LimitField
            label="Minimum closed trades"
            value={qualification.minClosedTrades}
            fallback={5}
            disabled={limited}
            onChange={(value) => {
              patchIn("qualification", { minClosedTrades: value });
            }}
          />
          <LimitField
            label="Consistency cap"
            value={qualification.consistencyCapPercent}
            fallback={40}
            suffix="%"
            disabled={limited}
            hint="No single day may bring more than this share of the total profit."
            onChange={(value) => {
              patchIn("qualification", { consistencyCapPercent: value });
            }}
          />
          <LimitField
            label="Count only the first trades"
            value={qualification.countedTradesLimit}
            fallback={50}
            disabled={limited}
            onChange={(value) => {
              patchIn("qualification", { countedTradesLimit: value });
            }}
          />
          <NumberField
            label="Drawdown floor"
            value={qualification.minimumDrawdownPercent}
            suffix="%"
            disabled={limited}
            hint="Used as the smallest drawdown in ratio scores, so tiny drawdowns don't give huge scores."
            onChange={(value) => {
              patchIn("qualification", { minimumDrawdownPercent: value ?? 1 });
            }}
          />
          <Toggle
            label="Must finish above the starting balance"
            checked={qualification.finishAboveStart}
            disabled={limited}
            onChange={(checked) => {
              patchIn("qualification", { finishAboveStart: checked });
            }}
          />
        </Section>

        <Section id="ranking" title="Ranking and leaderboard">
          <Select
            label="Rank traders by"
            value={settings.rankingMethod}
            disabled={limited}
            hint={RANKING_EXPLAINERS[settings.rankingMethod]}
            options={RANKING_METHOD_VALUES.map((value) => ({
              value,
              label: RANKING_LABELS[value],
            }))}
            onChange={(value) => {
              patch("rankingMethod", value as CompetitionSettings["rankingMethod"]);
            }}
          />
          <Select
            label="Ties"
            value={settings.tieBreak}
            disabled={limited}
            options={TIE_BREAK_VALUES.map((value) => ({ value, label: TIE_BREAK_LABELS[value] }))}
            onChange={(value) => {
              patch("tieBreak", value as CompetitionSettings["tieBreak"]);
            }}
          />
          <Segmented
            label="Names on the leaderboard"
            value={leaderboard.names}
            options={[
              { value: "nickname", label: "Nicknames" },
              { value: "real_name", label: "Real names" },
              { value: "masked", label: "Masked names" },
            ]}
            onChange={(value) => {
              patchIn("leaderboard", { names: value });
            }}
          />
          <NumberField
            label="Refresh ranks every"
            value={leaderboard.refreshSeconds}
            suffix="sec"
            disabled={limited}
            step="1"
            onChange={(value) => {
              patchIn("leaderboard", { refreshSeconds: value ?? 300 });
            }}
          />
          <CheckList
            label="Columns"
            items={LEADERBOARD_COLUMN_VALUES.map((value) => ({
              id: value,
              name: COLUMN_LABELS[value],
            }))}
            selected={leaderboard.columns}
            empty=""
            onChange={(ids) => {
              patchIn("leaderboard", {
                columns: LEADERBOARD_COLUMN_VALUES.filter((value) => ids.includes(value)),
              });
            }}
          />
          <div className="flex flex-col gap-3">
            <Toggle
              label="Show the leaderboard while it runs"
              checked={leaderboard.visibleDuringCompetition}
              disabled={limited}
              onChange={(checked) => {
                patchIn("leaderboard", { visibleDuringCompetition: checked });
              }}
            />
            <Toggle
              label="Show traders removed from the ranking"
              checked={leaderboard.showRemoved}
              disabled={limited}
              onChange={(checked) => {
                patchIn("leaderboard", { showRemoved: checked });
              }}
            />
            <LimitField
              label="Show only the top places"
              value={leaderboard.placesShown}
              fallback={50}
              disabled={limited}
              onChange={(value) => {
                patchIn("leaderboard", { placesShown: value });
              }}
            />
          </div>
        </Section>

        <TeamsSection
          teams={settings.teams}
          limited={limited}
          savedKeys={savedTeamKeys}
          onChange={(teams) => {
            patch("teams", teams);
          }}
        />

        <Section
          id="awards"
          title="Recognition"
          description="Winners get certificates and badges, never money."
        >
          <NumberField
            label="Podium places"
            value={awards.podiumPlaces}
            step="1"
            onChange={(value) => {
              patchIn("awards", { podiumPlaces: value ?? 3 });
            }}
          />
          <LimitField
            label="Merit places through"
            value={awards.meritThroughPlace}
            fallback={10}
            hint="For example 10 gives merit to every place after the podium up to 10th."
            onChange={(value) => {
              patchIn("awards", { meritThroughPlace: value });
            }}
          />
          <div className="flex flex-col gap-3 sm:col-span-2">
            <span className={`${hintClassName} font-semibold`}>Special awards</span>
            <div className="grid gap-3 sm:grid-cols-2">
              <Toggle
                label={AWARD_LABELS.best_risk_manager}
                hint="Smallest drawdown among profitable traders."
                checked={awards.bestRiskManager}
                onChange={(checked) => {
                  patchIn("awards", { bestRiskManager: checked });
                }}
              />
              <Toggle
                label={AWARD_LABELS.most_consistent}
                checked={awards.mostConsistent}
                onChange={(checked) => {
                  patchIn("awards", { mostConsistent: checked });
                }}
              />
              <Toggle
                label={AWARD_LABELS.best_journal}
                hint="Needs mentor reviews."
                checked={awards.bestJournal}
                onChange={(checked) => {
                  patchIn("awards", { bestJournal: checked });
                }}
              />
              <Toggle
                label={AWARD_LABELS.most_improved}
                hint="Compared with the trader's previous competition."
                checked={awards.mostImproved}
                onChange={(checked) => {
                  patchIn("awards", { mostImproved: checked });
                }}
              />
              <Toggle
                label={AWARD_LABELS.rule_perfect}
                checked={awards.rulePerfect}
                onChange={(checked) => {
                  patchIn("awards", { rulePerfect: checked });
                }}
              />
              <Toggle
                label="Participation award"
                checked={awards.participation}
                onChange={(checked) => {
                  patchIn("awards", { participation: checked });
                }}
              />
            </div>
          </div>
          <Select
            label="Certificate for winners"
            value={awards.winnerCertificateTemplateId ?? ""}
            options={templateOptions}
            hint={
              options.certificateTemplates.length === 0
                ? "Publish a certificate design first to choose one here."
                : "Podium, merit and special awards."
            }
            onChange={(value) => {
              patchIn("awards", { winnerCertificateTemplateId: value || null });
            }}
          />
          <Select
            label="Certificate for participation"
            value={awards.participationCertificateTemplateId ?? ""}
            options={templateOptions}
            onChange={(value) => {
              patchIn("awards", { participationCertificateTemplateId: value || null });
            }}
          />
          <div className="flex flex-col gap-3 sm:col-span-2">
            <span className={`${hintClassName} font-semibold`}>Badge for each award</span>
            <div className="grid gap-4 sm:grid-cols-2">
              {AWARD_KEYS.filter((key) => key !== "team_podium" || settings.teams.enabled).map(
                (key) => (
                  <Select
                    key={key}
                    label={AWARD_LABELS[key]}
                    value={awards.badgeIds[key] ?? ""}
                    options={badgeOptions}
                    onChange={(value) => {
                      patchIn("awards", { badgeIds: { ...awards.badgeIds, [key]: value || null } });
                    }}
                  />
                ),
              )}
            </div>
            <p className={`m-0 ${hintClassName}`}>
              A learner holds each badge once: if they already have it, they keep the one they have.
            </p>
          </div>
        </Section>

        <Section id="learning" title="Learning">
          <div className="flex flex-col gap-3">
            <Toggle
              label="Rules quiz before joining"
              hint="Three quick questions made from these rules."
              checked={learning.rulesQuiz}
              disabled={limited}
              onChange={(checked) => {
                patchIn("learning", { rulesQuiz: checked });
              }}
            />
            <Toggle
              label="Personal behaviour report"
              checked={learning.personalReport}
              disabled={limited}
              onChange={(checked) => {
                patchIn("learning", { personalReport: checked });
              }}
            />
            <Toggle
              label="Mentor reviews"
              hint="Mentors score entries; needed to rank by mentor score."
              checked={learning.mentorReviews}
              disabled={limited}
              onChange={(checked) => {
                patchIn("learning", { mentorReviews: checked });
              }}
            />
            <Toggle
              label="Reflection required to finish"
              checked={learning.reflectionRequired}
              disabled={limited}
              onChange={(checked) => {
                patchIn("learning", { reflectionRequired: checked });
              }}
            />
            <Toggle
              label="Copy closed trades to the trade journal"
              checked={learning.copyToTradeJournal}
              disabled={limited}
              onChange={(checked) => {
                patchIn("learning", { copyToTradeJournal: checked });
              }}
            />
          </div>
          <div className="flex flex-col gap-5">
            <TextField
              label="Kickoff session link"
              type="url"
              value={learning.kickoffUrl ?? ""}
              placeholder="https://"
              onChange={(value) => {
                patchIn("learning", { kickoffUrl: value.trim() || null });
              }}
            />
            <TextField
              label="Debrief session link"
              type="url"
              value={learning.debriefUrl ?? ""}
              placeholder="https://"
              onChange={(value) => {
                patchIn("learning", { debriefUrl: value.trim() || null });
              }}
            />
            <NumberField
              label="Review time before results are final"
              value={settings.reviewHours}
              suffix="hours"
              step="1"
              disabled={limited}
              onChange={(value) => {
                patch("reviewHours", value ?? 0);
              }}
            />
          </div>
        </Section>

        {saveError ? (
          <p role="alert" className={alertErrorClassName}>
            {saveError}
          </p>
        ) : null}
        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t border-[var(--admin-border)] bg-[var(--admin-surface)] px-1 py-4">
          <button
            type="button"
            className={primaryButtonClassName}
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? (
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
            ) : null}
            {mode === "create" ? "Create competition" : "Save changes"}
          </button>
          <Link
            href={
              competitionId
                ? `/admin/trading-competitions/${competitionId}`
                : "/admin/trading-competitions"
            }
            className={outlineButtonClassName}
          >
            Cancel
          </Link>
          {mode === "create" ? (
            <span className={hintClassName}>
              It's saved as a draft. Learners see it once you publish.
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function CheckList({
  label,
  items,
  selected,
  onChange,
  empty,
  disabled,
}: {
  label: string;
  items: Option[];
  selected: string[];
  onChange: (ids: string[]) => void;
  empty: string;
  disabled?: boolean;
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[13px] font-medium text-[var(--admin-on-surface-variant)]">
        {label}
      </legend>
      {items.length === 0 ? (
        <p className={`m-0 ${hintClassName}`}>{empty}</p>
      ) : (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--admin-border)] p-2">
          {items.map((item) => (
            <label
              key={item.id}
              className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-[var(--admin-on-surface)] hover:bg-[var(--admin-surface-high)]"
            >
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--admin-primary)]"
                checked={selected.includes(item.id)}
                disabled={disabled}
                onChange={(event) => {
                  onChange(
                    event.target.checked
                      ? [...selected, item.id]
                      : selected.filter((id) => id !== item.id),
                  );
                }}
              />
              {item.name}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function SessionFields({
  hours,
  onChange,
  disabled,
}: {
  hours: Extract<CompetitionSettings["marketHours"], { mode: "sessions" }>;
  onChange: (hours: Extract<CompetitionSettings["marketHours"], { mode: "sessions" }>) => void;
  disabled: boolean;
}) {
  return (
    <>
      <TextField
        label="Session opens (UTC)"
        type="time"
        value={minuteToTime(hours.startMinuteUtc)}
        disabled={disabled}
        onChange={(value) => {
          const minute = timeToMinute(value);
          if (minute !== null) onChange({ ...hours, startMinuteUtc: minute });
        }}
      />
      <NumberField
        label="Session length"
        value={hours.lengthMinutes}
        suffix="min"
        step="1"
        disabled={disabled}
        onChange={(value) => {
          onChange({ ...hours, lengthMinutes: value ?? 60 });
        }}
      />
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0 sm:col-span-2">
        <legend className="mb-1.5 p-0 text-[13px] font-medium text-[var(--admin-on-surface-variant)]">
          Days (none ticked means every day)
        </legend>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((name, day) => {
            const on = hours.weekdays.includes(day);
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => {
                  onChange({
                    ...hours,
                    weekdays: on
                      ? hours.weekdays.filter((d) => d !== day)
                      : [...hours.weekdays, day].sort(),
                  });
                }}
                className={`h-9 w-12 rounded-lg border text-sm font-semibold disabled:opacity-60 ${
                  on
                    ? "border-[var(--admin-primary)] bg-[color-mix(in_srgb,var(--admin-primary)_10%,var(--admin-surface))] text-[var(--admin-primary)]"
                    : "border-[var(--admin-border)] text-[var(--admin-on-surface-variant)]"
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>
      </fieldset>
    </>
  );
}

function ScenarioPlan({
  scenarios,
  totalMinutes,
  planMinutes,
  onChange,
  disabled,
}: {
  scenarios: CompetitionSettings["market"]["scenarios"];
  totalMinutes: number;
  planMinutes: number;
  onChange: (scenarios: CompetitionSettings["market"]["scenarios"]) => void;
  disabled: boolean;
}) {
  const update = (index: number, change: Partial<(typeof scenarios)[number]>) => {
    onChange(scenarios.map((scenario, i) => (i === index ? { ...scenario, ...change } : scenario)));
  };
  const hours = (minutes: number) => formatNumber(minutes / 60, { maximumFractionDigits: 1 });
  return (
    <div className="flex flex-col gap-3 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="m-0 text-sm font-semibold text-[var(--admin-on-surface)]">Scenario plan</p>
          <p className={`m-0 ${hintClassName}`}>
            The market plays these in order. The plan covers {hours(planMinutes)} of about{" "}
            {hours(totalMinutes)} market hours; it's trimmed to fit, and any time left over trades
            normally.
          </p>
        </div>
        <button
          type="button"
          className={outlineButtonClassName}
          disabled={disabled || totalMinutes === 0}
          onClick={() => {
            onChange(
              suggestedScenarios(Math.max(1, totalMinutes)).map((scenario) => ({
                kind: scenario.kind,
                minutes: scenario.minutes,
                strength: scenario.strength ?? 1,
              })),
            );
          }}
        >
          <Wand2 className="h-4 w-4" aria-hidden="true" />
          Suggest a plan
        </button>
      </div>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {scenarios.map((scenario, index) => (
          <li
            key={`${String(index)}-${scenario.kind}`}
            className="grid items-end gap-3 rounded-lg border border-[var(--admin-border)] p-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_auto]"
          >
            <Select
              label={`Step ${String(index + 1)}`}
              value={scenario.kind}
              disabled={disabled}
              options={SCENARIO_KIND_VALUES.map((value) => ({
                value,
                label: SCENARIO_LABELS[value],
              }))}
              onChange={(value) => {
                update(index, { kind: value as (typeof scenarios)[number]["kind"] });
              }}
            />
            <NumberField
              label="Minutes"
              value={scenario.minutes}
              step="1"
              disabled={disabled}
              onChange={(value) => {
                update(index, { minutes: Math.max(1, Math.round(value ?? 1)) });
              }}
            />
            <NumberField
              label="Strength"
              value={scenario.strength}
              disabled={disabled}
              hint="0.25 to 4"
              onChange={(value) => {
                update(index, { strength: value ?? 1 });
              }}
            />
            <button
              type="button"
              className={`${iconButtonClassName} mb-2`}
              aria-label={`Remove step ${String(index + 1)}`}
              disabled={disabled || scenarios.length === 1}
              onClick={() => {
                onChange(scenarios.filter((_, i) => i !== index));
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={`${outlineButtonClassName} w-fit`}
        disabled={disabled || scenarios.length >= 200}
        onClick={() => {
          onChange([...scenarios, { kind: "normal", minutes: 240, strength: 1 }]);
        }}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        Add a step
      </button>
    </div>
  );
}
