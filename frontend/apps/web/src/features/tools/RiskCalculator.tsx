"use client";

import { useId, useState } from "react";
import { formatMoneyMinor } from "../../lib/format/academy-settings";
import { calculateRisk, readNumber } from "./risk-calculator-model";

type Field = {
  key:
    | "accountSize"
    | "riskPercent"
    | "entryPrice"
    | "stopPrice"
    | "targetPrice"
    | "pointValue"
    | "dailyLossLimit";
  label: string;
  hint?: string;
  optional?: boolean;
};

const FIELDS: readonly Field[] = [
  { key: "accountSize", label: "Account size" },
  { key: "riskPercent", label: "Risk per trade (%)", hint: "Most funded traders risk 0.5 to 1%." },
  { key: "entryPrice", label: "Entry price" },
  { key: "stopPrice", label: "Stop-loss price" },
  { key: "targetPrice", label: "Target price", optional: true },
  {
    key: "pointValue",
    label: "Value of one point",
    hint: "What one unit gains or loses when price moves by 1. Use 1 for shares.",
  },
  {
    key: "dailyLossLimit",
    label: "Daily loss limit",
    hint: "Your prop firm's limit for one day, as an amount.",
    optional: true,
  },
];

const inputClass =
  "h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25";

function money(amount: number): string {
  return formatMoneyMinor(Math.round(amount * 100));
}

function units(value: number): string {
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: value >= 100 ? 0 : value >= 1 ? 2 : 4,
  }).format(value);
}

/**
 * The risk calculator (free tools, QA review 1 D4): position size from the
 * account, the risk per trade and the stop. Works without an account.
 */
export function RiskCalculator() {
  const id = useId();
  const [values, setValues] = useState<Record<Field["key"], string>>({
    accountSize: "100000",
    riskPercent: "1",
    entryPrice: "",
    stopPrice: "",
    targetPrice: "",
    pointValue: "1",
    dailyLossLimit: "",
  });

  const number = (key: Field["key"]) => readNumber(values[key]);
  const ready = values.entryPrice.trim() !== "" && values.stopPrice.trim() !== "";
  const result = ready
    ? calculateRisk({
        accountSize: number("accountSize") ?? Number.NaN,
        riskPercent: number("riskPercent") ?? Number.NaN,
        entryPrice: number("entryPrice") ?? Number.NaN,
        stopPrice: number("stopPrice") ?? Number.NaN,
        targetPrice: number("targetPrice"),
        pointValue: number("pointValue") ?? Number.NaN,
        dailyLossLimit: number("dailyLossLimit"),
      })
    : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <form
        className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2 sm:p-6"
        onSubmit={(event) => {
          event.preventDefault();
        }}
        aria-label="Trade details"
      >
        {FIELDS.map((field) => (
          <label
            key={field.key}
            className="flex flex-col gap-1.5 text-sm font-medium text-foreground"
          >
            <span>
              {field.label}
              {field.optional ? (
                <span className="font-normal text-muted-foreground"> (optional)</span>
              ) : null}
            </span>
            <input
              inputMode="decimal"
              autoComplete="off"
              className={inputClass}
              value={values[field.key]}
              aria-describedby={field.hint ? `${id}-${field.key}-hint` : undefined}
              onChange={(event) => {
                setValues((current) => ({ ...current, [field.key]: event.target.value }));
              }}
            />
            {field.hint ? (
              <span
                id={`${id}-${field.key}-hint`}
                className="text-xs font-normal text-muted-foreground"
              >
                {field.hint}
              </span>
            ) : null}
          </label>
        ))}
      </form>

      <section
        aria-live="polite"
        aria-label="Result"
        className="rounded-2xl border border-border bg-card p-5 sm:p-6"
      >
        {!result ? (
          <p className="m-0 text-sm text-muted-foreground">
            Enter your entry and stop-loss prices to see how big your position can be.
          </p>
        ) : !result.ok ? (
          <p role="alert" className="m-0 text-sm text-destructive-text">
            {result.message}
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            <div>
              <p className="m-0 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Position size ({result.direction})
              </p>
              <p className="m-0 mt-1 text-3xl font-extrabold text-foreground">
                {units(result.positionSize)} <span className="text-base font-semibold">units</span>
              </p>
              <p className="m-0 mt-1 text-sm text-muted-foreground">
                Worth {money(result.positionValue)} at your entry price.
              </p>
            </div>
            <dl className="m-0 grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">You risk</dt>
                <dd className="m-0 font-bold text-foreground">{money(result.riskAmount)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Stop distance</dt>
                <dd className="m-0 font-bold text-foreground">
                  {units(result.stopDistance)} points
                </dd>
              </div>
              {result.rewardToRisk !== null && result.potentialProfit !== null ? (
                <>
                  <div>
                    <dt className="text-muted-foreground">Reward to risk</dt>
                    <dd className="m-0 font-bold text-foreground">
                      {result.rewardToRisk.toFixed(2)} : 1
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">At your target</dt>
                    <dd className="m-0 font-bold text-success-text">
                      +{money(result.potentialProfit)}
                    </dd>
                  </div>
                </>
              ) : null}
            </dl>
            {result.lossesToDailyLimit !== null ? (
              <p className="m-0 rounded-lg bg-muted px-3 py-2.5 text-sm text-foreground">
                {result.lossesToDailyLimit === 0
                  ? "One losing trade at this size goes past your daily loss limit. Risk less per trade."
                  : `You can lose ${String(result.lossesToDailyLimit)} ${
                      result.lossesToDailyLimit === 1 ? "trade" : "trades"
                    } in a row at this size before reaching your daily loss limit.`}
              </p>
            ) : null}
            {result.rewardToRisk !== null && result.rewardToRisk < 1 ? (
              <p className="m-0 text-sm text-muted-foreground">
                Your target is closer than your stop: you need to win more than half of these trades
                to come out ahead.
              </p>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
