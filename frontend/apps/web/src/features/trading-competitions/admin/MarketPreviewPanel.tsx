"use client";

import { useState } from "react";
import { Eye, Loader2 } from "lucide-react";
import { ClientApiError } from "../../../lib/client-api";
import { formatNumber } from "../../../lib/format/academy-format";
import {
  alertErrorClassName,
  outlineButtonClassName,
  panelBodyClassName,
  panelClassName,
  panelHeaderClassName,
} from "../../gamification/gamification-admin-shared";
import { CandleChart } from "../CandleChart";
import { getMarketPreview } from "../competition-api";
import { SCENARIO_LABELS, price } from "../competition-format";
import type { MarketPreview } from "../competition-types";
import { hintClassName } from "./settings-fields";

/** The whole simulated market, for the academy only. Learners never see future prices. */
export function MarketPreviewPanel({ competitionId }: { competitionId: string }) {
  const [preview, setPreview] = useState<MarketPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setPreview((await getMarketPreview(competitionId)).data);
    } catch (caught) {
      setError(
        caught instanceof ClientApiError ? caught.message : "The market couldn't be loaded.",
      );
    } finally {
      setLoading(false);
    }
  };

  const closes = preview?.candles.map((candle) => candle.c) ?? [];
  return (
    <section aria-labelledby="market-preview" className={panelClassName}>
      <header className={panelHeaderClassName}>
        <div>
          <h2
            id="market-preview"
            className="m-0 text-base font-semibold text-[var(--admin-on-surface)]"
          >
            Market preview
          </h2>
          <p className={`m-0 mt-0.5 ${hintClassName}`}>
            The full price path from your seed and scenario plan. Only admins can see this; keep it
            private so nobody knows what's coming.
          </p>
        </div>
        {preview ? null : (
          <button
            type="button"
            className={outlineButtonClassName}
            disabled={loading}
            onClick={() => void load()}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
            Show the market
          </button>
        )}
      </header>
      {error ? (
        <div className={panelBodyClassName}>
          <p role="alert" className={`m-0 ${alertErrorClassName}`}>
            {error}
          </p>
        </div>
      ) : null}
      {preview ? (
        <div className={`${panelBodyClassName} flex flex-col gap-4`}>
          {preview.candles.length > 0 ? (
            <CandleChart
              candles={preview.candles}
              bands={preview.timeline
                .filter((segment) => segment.kind !== "normal")
                .map((segment) => ({
                  startsAt: segment.startsAt,
                  endsAt: segment.endsAt,
                  label: SCENARIO_LABELS[segment.kind],
                }))}
              palette="admin"
              longRange
              height={320}
              label="Simulated gold price for the whole competition"
            />
          ) : (
            <p className={`m-0 ${hintClassName}`}>Set dates and market hours to see the market.</p>
          )}
          <dl className="m-0 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <dt className={hintClassName}>Market time</dt>
              <dd className="m-0 font-semibold tabular-nums text-[var(--admin-on-surface)]">
                {formatNumber(Math.round(preview.totalMarketMinutes / 60))} hours
              </dd>
            </div>
            <div>
              <dt className={hintClassName}>Lowest</dt>
              <dd className="m-0 font-semibold tabular-nums text-[var(--admin-on-surface)]">
                {closes.length ? price(Math.min(...preview.candles.map((c) => c.l))) : "-"}
              </dd>
            </div>
            <div>
              <dt className={hintClassName}>Highest</dt>
              <dd className="m-0 font-semibold tabular-nums text-[var(--admin-on-surface)]">
                {closes.length ? price(Math.max(...preview.candles.map((c) => c.h))) : "-"}
              </dd>
            </div>
            <div>
              <dt className={hintClassName}>Opens at</dt>
              <dd className="m-0 font-semibold tabular-nums text-[var(--admin-on-surface)]">
                {preview.candles[0] ? price(preview.candles[0].o) : "-"}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </section>
  );
}
