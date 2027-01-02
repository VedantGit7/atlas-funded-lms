"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatDateTime, formatTime } from "../../lib/format/academy-format";
import { price as formatPrice } from "./competition-format";

/**
 * A candlestick chart drawn as SVG from the candles the API sends. It is a
 * data chart, not decoration: the learner trades from it and the admin checks
 * the simulated market with it. Colours come from theme tokens, so it follows
 * light and dark mode.
 */

export type ChartCandle = { t: number; o: number; h: number; l: number; c: number };

export type ChartLine = {
  value: number;
  label: string;
  tone: "entry" | "stop" | "target" | "quote";
};

export type ChartBand = { startsAt: number; endsAt: number; label: string };

type Palette = "learner" | "admin";

const TONES: Record<
  Palette,
  Record<"up" | "down" | "grid" | "text" | ChartLine["tone"], string>
> = {
  learner: {
    up: "fill-success stroke-success",
    down: "fill-destructive stroke-destructive",
    grid: "stroke-border",
    text: "fill-muted-foreground",
    entry: "stroke-primary",
    stop: "stroke-destructive",
    target: "stroke-success",
    quote: "stroke-foreground",
  },
  admin: {
    up: "fill-[var(--admin-success)] stroke-[var(--admin-success)]",
    down: "fill-[var(--admin-danger)] stroke-[var(--admin-danger)]",
    grid: "stroke-[var(--admin-border)]",
    text: "fill-[var(--admin-on-surface-variant)]",
    entry: "stroke-[var(--admin-primary)]",
    stop: "stroke-[var(--admin-danger)]",
    target: "stroke-[var(--admin-success)]",
    quote: "stroke-[var(--admin-on-surface)]",
  },
};

const LABEL_FILL: Record<Palette, Record<ChartLine["tone"], string>> = {
  learner: {
    entry: "fill-primary",
    stop: "fill-destructive",
    target: "fill-success",
    quote: "fill-foreground",
  },
  admin: {
    entry: "fill-[var(--admin-primary)]",
    stop: "fill-[var(--admin-danger)]",
    target: "fill-[var(--admin-success)]",
    quote: "fill-[var(--admin-on-surface)]",
  },
};

const PAD = { top: 12, right: 64, bottom: 24, left: 8 };

const LABEL_GAP = 12;

/** Moves label positions apart so each is at least LABEL_GAP from the next, keeping their order. */
function spreadLabels(positions: number[]): number[] {
  const order = positions.map((position, index) => ({ position, index }));
  order.sort((a, b) => a.position - b.position);
  const placed = new Array<number>(positions.length);
  let previous = Number.NEGATIVE_INFINITY;
  for (const item of order) {
    const next = Math.max(item.position, previous + LABEL_GAP);
    placed[item.index] = next;
    previous = next;
  }
  return placed;
}

/** Joins every `size` candles into one: first open, highest high, lowest low, last close. */
function mergeCandles(candles: ChartCandle[], size: number): ChartCandle[] {
  const merged: ChartCandle[] = [];
  for (let start = 0; start < candles.length; start += size) {
    const group = candles.slice(start, start + size);
    const first = group[0];
    const last = group.at(-1);
    if (!first || !last) continue;
    merged.push({
      t: first.t,
      o: first.o,
      h: Math.max(...group.map((candle) => candle.h)),
      l: Math.min(...group.map((candle) => candle.l)),
      c: last.c,
    });
  }
  return merged;
}

function niceTicks(min: number, max: number, count: number): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const first = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let value = first; value <= max + 1e-9; value += step) ticks.push(value);
  return ticks;
}

export function CandleChart({
  candles,
  lines = [],
  bands = [],
  height = 320,
  palette = "learner",
  longRange = false,
  label,
}: {
  candles: ChartCandle[];
  lines?: ChartLine[];
  bands?: ChartBand[];
  height?: number;
  palette?: Palette;
  /** Days rather than minutes along the bottom (the admin's whole-market preview). */
  longRange?: boolean;
  label: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next && next > 0) setWidth(Math.round(next));
    });
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, []);

  const tones = TONES[palette];
  const layout = useMemo(() => {
    const plotWidth = Math.max(40, width - PAD.left - PAD.right);
    const plotHeight = Math.max(40, height - PAD.top - PAD.bottom);
    // Keep each candle at least 3px wide. The live chart shows the most recent
    // ones that fit; the whole-market preview merges neighbours so it keeps every day.
    const fit = Math.max(10, Math.floor(plotWidth / 3));
    const shown =
      candles.length <= fit
        ? candles
        : longRange
          ? mergeCandles(candles, Math.ceil(candles.length / fit))
          : candles.slice(candles.length - fit);
    const values = shown.flatMap((candle) => [candle.h, candle.l]);
    for (const line of lines) values.push(line.value);
    let low = values.length ? Math.min(...values) : 0;
    let high = values.length ? Math.max(...values) : 1;
    const margin = (high - low || Math.abs(high) * 0.001 || 1) * 0.08;
    low -= margin;
    high += margin;
    const slot = plotWidth / Math.max(shown.length, 1);
    const y = (value: number) => PAD.top + ((high - value) / (high - low)) * plotHeight;
    const x = (index: number) => PAD.left + slot * index + slot / 2;
    return { plotWidth, plotHeight, shown, low, high, slot, x, y };
  }, [candles, lines, width, height, longRange]);

  const { shown, slot, x, y, low, high, plotWidth } = layout;
  // Line labels (entry, stop, target, price) sit on the right edge: spread them
  // so none overlap, and drop axis prices that would sit under one.
  const labelY = spreadLabels(lines.map((line) => y(line.value)));
  const ticks = niceTicks(low, high, 5).filter((tick) =>
    labelY.every((position) => Math.abs(position - y(tick)) >= LABEL_GAP),
  );
  // Up to four time labels; fewer when there are only a few candles.
  const timeIndexes =
    shown.length > 1
      ? [...new Set(Array.from({ length: 4 }, (_, i) => Math.round((i * (shown.length - 1)) / 3)))]
      : [];
  const last = shown.at(-1);
  const first = shown[0];
  const startT = first?.t ?? 0;
  const endT = last?.t ?? 0;
  const timeToX = (t: number) =>
    endT === startT ? PAD.left : PAD.left + ((t - startT) / (endT - startT)) * plotWidth;

  const summary = last
    ? `${label}. Last price ${formatPrice(last.c)}, range ${formatPrice(low)} to ${formatPrice(high)}.`
    : `${label}. No prices yet.`;

  return (
    <div ref={boxRef} className="w-full">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        role="img"
        aria-label={summary}
        className="block max-w-full select-none"
      >
        {bands.map((band, index) => {
          const x1 = Math.max(PAD.left, timeToX(band.startsAt));
          const x2 = Math.min(PAD.left + plotWidth, timeToX(band.endsAt));
          if (x2 - x1 < 1) return null;
          return (
            <g key={`${band.label}-${String(index)}`}>
              <rect
                x={x1}
                y={PAD.top}
                width={x2 - x1}
                height={layout.plotHeight}
                className={
                  index % 2 === 0
                    ? palette === "admin"
                      ? "fill-[var(--admin-surface-high)]"
                      : "fill-muted"
                    : "fill-transparent"
                }
                opacity={0.6}
              />
              {x2 - x1 > 56 ? (
                <text x={x1 + 4} y={PAD.top + 12} className={`${tones.text} text-[10px]`}>
                  {band.label}
                </text>
              ) : null}
            </g>
          );
        })}

        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={PAD.left + plotWidth}
              y1={y(tick)}
              y2={y(tick)}
              className={tones.grid}
              strokeWidth={1}
              strokeDasharray="2 4"
            />
            <text
              x={PAD.left + plotWidth + 6}
              y={y(tick) + 3}
              className={`${tones.text} text-[10px] tabular-nums`}
            >
              {formatPrice(tick)}
            </text>
          </g>
        ))}

        {shown.map((candle, index) => {
          const up = candle.c >= candle.o;
          const bodyTop = y(Math.max(candle.o, candle.c));
          const bodyHeight = Math.max(1, Math.abs(y(candle.o) - y(candle.c)));
          const bodyWidth = Math.min(14, Math.max(1, slot * 0.64));
          return (
            <g key={candle.t} className={up ? tones.up : tones.down}>
              <line x1={x(index)} x2={x(index)} y1={y(candle.h)} y2={y(candle.l)} strokeWidth={1} />
              <rect
                x={x(index) - bodyWidth / 2}
                y={bodyTop}
                width={bodyWidth}
                height={bodyHeight}
                strokeWidth={0}
              />
            </g>
          );
        })}

        {lines.map((line, index) => (
          <g key={`${line.tone}-${line.label}-${String(line.value)}`}>
            <line
              x1={PAD.left}
              x2={PAD.left + plotWidth}
              y1={y(line.value)}
              y2={y(line.value)}
              className={tones[line.tone]}
              strokeWidth={line.tone === "quote" ? 1 : 1.25}
              strokeDasharray={
                line.tone === "quote" ? "4 3" : line.tone === "entry" ? undefined : "6 3"
              }
            />
            <text
              x={PAD.left + plotWidth + 6}
              y={(labelY[index] ?? y(line.value)) + 3}
              className={`${LABEL_FILL[palette][line.tone]} text-[10px] font-semibold tabular-nums`}
            >
              {line.label}
            </text>
          </g>
        ))}

        {timeIndexes.map((index) => {
          const candle = shown[index];
          if (!candle) return null;
          return (
            <text
              key={`t-${String(index)}`}
              x={x(index)}
              y={height - 6}
              textAnchor={index === 0 ? "start" : index === shown.length - 1 ? "end" : "middle"}
              className={`${tones.text} text-[10px] tabular-nums`}
            >
              {longRange
                ? formatDateTime(candle.t, { day: "numeric", month: "short" })
                : formatTime(candle.t, { hour: "numeric", minute: "2-digit" })}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
