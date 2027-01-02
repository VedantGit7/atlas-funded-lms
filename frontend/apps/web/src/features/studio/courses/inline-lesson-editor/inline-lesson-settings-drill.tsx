"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import type {
  StudioDrillResponse,
  drillSettingsSchema,
} from "@atlas/contracts/drills/drills.schemas";
import { ClientApiError, clientApi } from "../../../../lib/client-api";
import { RoleToggle } from "../admin-form-dropdown-shared";
import { builderHelperClassName, fieldClassName } from "../course-builder-shared";
import { inlineLessonPrimaryDarkButtonClassName } from "./inline-lesson-editor-shared";
import { LessonSettingsFieldLabel } from "./inline-lesson-settings-shared";

type DrillSettings = z.input<typeof drillSettingsSchema>;
type Checks = DrillSettings["checks"];

const SCENARIOS: ReadonlyArray<{ value: DrillSettings["market"]["scenario"]; label: string }> = [
  { value: "normal", label: "Normal trading" },
  { value: "calm_range", label: "Calm range" },
  { value: "uptrend", label: "Uptrend" },
  { value: "downtrend", label: "Downtrend" },
  { value: "choppy", label: "Choppy" },
  { value: "slow_grind", label: "Slow grind" },
  { value: "spike", label: "Spike" },
  { value: "crash", label: "Crash" },
  { value: "gap_up", label: "Gap up" },
  { value: "gap_down", label: "Gap down" },
];

export const DEFAULT_DRILL: DrillSettings = {
  title: "Place a trade with a stop loss",
  task: "Open a buy on gold. Put your stop loss no more than $5 from the price, and risk no more than 1% of your balance.",
  goal: "place_order",
  passCompletesLesson: true,
  market: { scenario: "normal", startPrice: 2350, minutes: 30, speed: 10, spread: 0.3 },
  account: { startingBalance: 10000, leverage: 20 },
  checks: {
    side: "buy",
    stopLossRequired: true,
    minStopDistance: null,
    maxStopDistance: 5,
    maxRiskPercent: 1,
    takeProfitRequired: false,
    minRewardRisk: null,
    minLots: null,
    maxLots: null,
  },
};

function NumberField({
  id,
  label,
  helper,
  value,
  disabled,
  step = "any",
  optional = false,
  onChange,
}: {
  id: string;
  label: string;
  helper?: string;
  value: number | null | undefined;
  disabled: boolean;
  step?: string;
  optional?: boolean;
  onChange: (value: number | null) => void;
}) {
  return (
    <div>
      <LessonSettingsFieldLabel htmlFor={id} label={label} {...(helper ? { helper } : {})} />
      <input
        id={id}
        type="number"
        step={step}
        inputMode="decimal"
        className={fieldClassName}
        disabled={disabled}
        placeholder={optional ? "Off" : undefined}
        value={value ?? ""}
        onChange={(event) => {
          const text = event.target.value.trim();
          onChange(text === "" ? null : Number(text));
        }}
      />
    </div>
  );
}

/**
 * Studio: the lesson's trading drill (competitor plan #13). The learner gets
 * the task and a short simulated gold market; every order is checked against
 * the rules set here. Saved on its own, apart from the lesson's other settings.
 */
export function LessonSettingsDrillSection({
  lessonId,
  disabled,
}: {
  lessonId: string;
  disabled: boolean;
}) {
  const [enabled, setEnabled] = useState(false);
  const [settings, setSettings] = useState<DrillSettings>(DEFAULT_DRILL);
  const [stats, setStats] = useState<StudioDrillResponse["data"]["stats"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    clientApi
      .get<StudioDrillResponse>(`/api/v1/lessons/${encodeURIComponent(lessonId)}/drill/settings`)
      .then((response) => {
        if (cancelled) return;
        setEnabled(response.data.enabled);
        if (response.data.settings) setSettings(response.data.settings);
        setStats(response.data.stats);
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(
            caught instanceof ClientApiError ? caught.message : "The drill couldn't be loaded.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  const patch = (change: Partial<DrillSettings>) => {
    setSettings((current) => ({ ...current, ...change }));
    setError(null);
  };
  const patchMarket = (change: Partial<DrillSettings["market"]>) => {
    patch({ market: { ...settings.market, ...change } });
  };
  const patchChecks = (change: Partial<Checks>) => {
    patch({ checks: { ...settings.checks, ...change } });
  };

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const response = await clientApi.put<StudioDrillResponse>(
        `/api/v1/lessons/${encodeURIComponent(lessonId)}/drill/settings`,
        { enabled, settings },
        `lesson-drill-${lessonId}`,
        { successMessage: enabled ? "Drill saved and on" : "Drill saved" },
      );
      if (response.data.settings) setSettings(response.data.settings);
      setStats(response.data.stats);
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "The drill couldn't be saved.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className={builderHelperClassName}>Loading the drill…</p>;
  }

  const off = disabled || saving;
  const checks = settings.checks;

  return (
    <div className="space-y-5">
      {error ? (
        <p role="alert" className="text-sm text-[var(--admin-danger)]">
          {error}
        </p>
      ) : null}

      <div className="space-y-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-5">
        <RoleToggle
          label="Show a trading drill in this lesson"
          checked={enabled}
          disabled={off}
          onChange={setEnabled}
        />
        {stats && stats.learners > 0 ? (
          <p className={builderHelperClassName}>
            {stats.learners} {stats.learners === 1 ? "learner has" : "learners have"} tried it,{" "}
            {stats.passed} passed.
          </p>
        ) : null}
        <div>
          <LessonSettingsFieldLabel htmlFor="drill-title" label="Title" />
          <input
            id="drill-title"
            className={fieldClassName}
            maxLength={80}
            disabled={off}
            value={settings.title}
            onChange={(e) => {
              patch({ title: e.target.value });
            }}
          />
        </div>
        <div>
          <LessonSettingsFieldLabel
            htmlFor="drill-task"
            label="Task"
            helper="What the learner should do, in plain words."
          />
          <textarea
            id="drill-task"
            className={`${fieldClassName} min-h-24`}
            maxLength={1000}
            disabled={off}
            value={settings.task}
            onChange={(e) => {
              patch({ task: e.target.value });
            }}
          />
        </div>
        <div>
          <LessonSettingsFieldLabel htmlFor="drill-goal" label="Passed when" />
          <select
            id="drill-goal"
            className={fieldClassName}
            disabled={off}
            value={settings.goal}
            onChange={(e) => {
              patch({ goal: e.target.value as DrillSettings["goal"] });
            }}
          >
            <option value="place_order">An order meets every check</option>
            <option value="close_in_profit">
              An order meets every check and then closes in profit
            </option>
          </select>
        </div>
        <RoleToggle
          label="Passing completes the lesson"
          checked={settings.passCompletesLesson ?? true}
          disabled={off}
          onChange={(value) => {
            patch({ passCompletesLesson: value });
          }}
        />
        <p className="text-xs text-[var(--admin-on-surface-variant)]">
          {(settings.passCompletesLesson ?? true)
            ? "Learners can't mark the lesson complete until they pass the drill."
            : "The drill is practice: learners mark the lesson complete themselves."}
        </p>
      </div>

      <div className="space-y-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-5">
        <LessonSettingsFieldLabel
          label="Checks on each order"
          helper="Leave a number empty to skip that check. Every learner order is marked against these."
        />
        <div>
          <LessonSettingsFieldLabel htmlFor="drill-side" label="Direction" />
          <select
            id="drill-side"
            className={fieldClassName}
            disabled={off}
            value={checks.side ?? "any"}
            onChange={(e) => {
              patchChecks({ side: e.target.value as Checks["side"] });
            }}
          >
            <option value="any">Buy or sell</option>
            <option value="buy">Must be a buy</option>
            <option value="sell">Must be a sell</option>
          </select>
        </div>
        <RoleToggle
          label="Stop loss required"
          checked={checks.stopLossRequired ?? true}
          disabled={off}
          onChange={(value) => {
            patchChecks({ stopLossRequired: value });
          }}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            id="drill-min-stop"
            label="Smallest stop distance ($)"
            optional
            value={checks.minStopDistance}
            disabled={off}
            onChange={(v) => {
              patchChecks({ minStopDistance: v });
            }}
          />
          <NumberField
            id="drill-max-stop"
            label="Largest stop distance ($)"
            optional
            value={checks.maxStopDistance}
            disabled={off}
            onChange={(v) => {
              patchChecks({ maxStopDistance: v });
            }}
          />
          <NumberField
            id="drill-risk"
            label="Most risk per trade (% of balance)"
            optional
            value={checks.maxRiskPercent}
            disabled={off}
            onChange={(v) => {
              patchChecks({ maxRiskPercent: v });
            }}
          />
          <NumberField
            id="drill-rr"
            label="Smallest reward to risk (e.g. 2)"
            optional
            value={checks.minRewardRisk}
            disabled={off}
            onChange={(v) => {
              patchChecks({ minRewardRisk: v });
            }}
          />
          <NumberField
            id="drill-min-lots"
            label="Smallest size (lots)"
            optional
            step="0.01"
            value={checks.minLots}
            disabled={off}
            onChange={(v) => {
              patchChecks({ minLots: v });
            }}
          />
          <NumberField
            id="drill-max-lots"
            label="Largest size (lots)"
            optional
            step="0.01"
            value={checks.maxLots}
            disabled={off}
            onChange={(v) => {
              patchChecks({ maxLots: v });
            }}
          />
        </div>
        <RoleToggle
          label="Take profit required"
          checked={checks.takeProfitRequired ?? false}
          disabled={off}
          onChange={(value) => {
            patchChecks({ takeProfitRequired: value });
          }}
        />
      </div>

      <div className="space-y-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-5">
        <LessonSettingsFieldLabel
          label="Simulated market"
          helper="Each try gets its own gold market of this kind. It only runs while the learner has the drill open."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <LessonSettingsFieldLabel htmlFor="drill-scenario" label="Market behaviour" />
            <select
              id="drill-scenario"
              className={fieldClassName}
              disabled={off}
              value={settings.market.scenario ?? "normal"}
              onChange={(e) => {
                patchMarket({ scenario: e.target.value as DrillSettings["market"]["scenario"] });
              }}
            >
              {SCENARIOS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
          </div>
          <NumberField
            id="drill-start"
            label="Starting price ($ per ounce)"
            value={settings.market.startPrice}
            disabled={off}
            onChange={(v) => {
              patchMarket({ startPrice: v ?? 2350 });
            }}
          />
          <NumberField
            id="drill-minutes"
            label="Length (market minutes)"
            step="1"
            value={settings.market.minutes}
            disabled={off}
            onChange={(v) => {
              patchMarket({ minutes: v ?? 30 });
            }}
          />
          <NumberField
            id="drill-speed"
            label="Speed (times real time)"
            helper="10 runs a 30-minute market in 3 minutes."
            step="1"
            value={settings.market.speed}
            disabled={off}
            onChange={(v) => {
              patchMarket({ speed: v ?? 10 });
            }}
          />
          <NumberField
            id="drill-spread"
            label="Spread ($)"
            value={settings.market.spread}
            disabled={off}
            onChange={(v) => {
              patchMarket({ spread: v ?? 0.3 });
            }}
          />
          <NumberField
            id="drill-balance"
            label="Virtual balance ($)"
            step="100"
            value={settings.account.startingBalance}
            disabled={off}
            onChange={(v) => {
              patch({ account: { ...settings.account, startingBalance: v ?? 10000 } });
            }}
          />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          className={inlineLessonPrimaryDarkButtonClassName}
          disabled={off}
          onClick={() => {
            void save();
          }}
        >
          {saving ? "Saving…" : "Save drill"}
        </button>
        <p className={builderHelperClassName}>
          The drill saves on its own. The lesson&apos;s Save button doesn&apos;t change it.
        </p>
      </div>
    </div>
  );
}
