/**
 * The simulated gold market for trading competitions.
 *
 * Competitions do not use a live or historical price feed: the academy's own
 * server generates a gold (XAU/USD) market. The whole price path is fixed by a
 * secret seed and the admin's scenario plan when the competition opens, so
 * every participant trades the identical prices, nobody can look the prices up
 * in advance, and staff can replay the market afterwards.
 *
 * Time is counted in market seconds: seconds during which the market is open.
 * Mapping market seconds to wall-clock time (sessions, breaks) is done by
 * market-clock.ts. This module is pure and deterministic: the same seed and
 * plan always give the same prices.
 */

export const SCENARIO_KINDS = [
  "calm_range",
  "uptrend",
  "downtrend",
  "choppy",
  "crash",
  "spike",
  "gap_up",
  "gap_down",
  "slow_grind",
  "normal",
] as const;

export type ScenarioKind = (typeof SCENARIO_KINDS)[number];

/** One block of the admin's scenario plan. */
export type ScenarioSegment = {
  kind: ScenarioKind;
  /** Length in market minutes. */
  minutes: number;
  /** 0.5 = half as strong as usual, 2 = twice as strong. Defaults to 1. */
  strength?: number;
};

export type MarketConfig = {
  /** Secret seed: any string. Kept on the server until the competition ends. */
  seed: string;
  /** Mid price the market starts from, in US dollars per ounce. */
  startPrice: number;
  /** Typical daily move as a fraction of price for "normal" (gold: about 0.01). */
  dailyVolatility: number;
  /** The scenario plan, played in order. */
  segments: readonly ScenarioSegment[];
};

/** A one-minute candle of mid prices. */
export type Candle = {
  /** Market minute index from the start of the competition. */
  minute: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

const SECONDS_PER_MINUTE = 60;
/** Volatility figures are per 24-hour trading day. */
const SECONDS_PER_DAY = 86_400;
const PRICE_DECIMALS = 100;
/** The market never goes below this share of its start price. */
const FLOOR_SHARE = 0.2;

export const MAX_MARKET_MINUTES = 60 * 24 * 62;

export function roundPrice(value: number): number {
  return Math.round(value * PRICE_DECIMALS) / PRICE_DECIMALS;
}

/* ------------------------------------------------------------------------ */
/* Random numbers                                                           */
/* ------------------------------------------------------------------------ */

/** 32-bit FNV-1a hash of a string. */
function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Small, fast, seedable generator (mulberry32). Returns numbers in [0, 1). */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A generator for one market minute, independent of every other minute. */
function randomForMinute(seed: string, minute: number): () => number {
  return createRandom(hashString(`${seed}:${minute}`));
}

/** Standard normal draw (Box-Muller). */
function normal(random: () => number): number {
  let u = random();
  while (u <= Number.EPSILON) u = random();
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/* ------------------------------------------------------------------------ */
/* Scenario behaviour                                                       */
/* ------------------------------------------------------------------------ */

/** How a scenario moves the price during one second. */
type Regime = {
  /** Volatility multiplier against the configured daily volatility. */
  volatility: number;
  /** Drift over the whole segment, as a fraction of price. */
  segmentDrift: number;
  /** Pull back towards the segment's anchor price (0 = none, 1 = strong). */
  meanReversion: number;
  /** One-off jump at the segment's first second, as a fraction of price. */
  openingJump: number;
  /** Share of the segment (from its start) over which the drift happens. */
  driftWindow: number;
};

function regimeFor(kind: ScenarioKind, strength: number, random: () => number): Regime {
  const base: Regime = {
    volatility: 1,
    segmentDrift: 0,
    meanReversion: 0,
    openingJump: 0,
    driftWindow: 1,
  };
  switch (kind) {
    case "normal":
      return base;
    case "calm_range":
      return { ...base, volatility: 0.45 * strength, meanReversion: 0.6 };
    case "slow_grind":
      return { ...base, volatility: 0.22 * strength, meanReversion: 0.3 };
    case "choppy":
      return { ...base, volatility: 1.6 * strength, meanReversion: 0.9 };
    case "uptrend":
      return { ...base, volatility: 0.9, segmentDrift: 0.018 * strength };
    case "downtrend":
      return { ...base, volatility: 0.9, segmentDrift: -0.018 * strength };
    case "crash":
      // A sharp fall in the first few minutes, then nervous trading.
      return {
        ...base,
        volatility: 2.2,
        segmentDrift: -(0.025 + random() * 0.01) * strength,
        driftWindow: 0.15,
      };
    case "spike":
      return {
        ...base,
        volatility: 2.2,
        segmentDrift: (0.025 + random() * 0.01) * strength,
        driftWindow: 0.15,
      };
    case "gap_up":
      return { ...base, openingJump: (0.008 + random() * 0.006) * strength };
    case "gap_down":
      return { ...base, openingJump: -(0.008 + random() * 0.006) * strength };
  }
}

/** Where each segment starts and ends, in market minutes. */
type PlannedSegment = ScenarioSegment & {
  startMinute: number;
  endMinute: number;
  regime: Regime;
};

function planSegments(config: MarketConfig): PlannedSegment[] {
  const planned: PlannedSegment[] = [];
  let start = 0;
  config.segments.forEach((segment, index) => {
    const minutes = Math.max(1, Math.floor(segment.minutes));
    const strength = segment.strength ?? 1;
    const random = createRandom(hashString(`${config.seed}:segment:${index}`));
    planned.push({
      ...segment,
      minutes,
      strength,
      startMinute: start,
      endMinute: start + minutes,
      regime: regimeFor(segment.kind, strength, random),
    });
    start += minutes;
  });
  return planned;
}

export function validateMarketConfig(config: MarketConfig): string[] {
  const problems: string[] = [];
  if (config.seed.length < 8) problems.push("The market seed must be at least 8 characters.");
  if (!(config.startPrice > 0)) problems.push("The starting price must be above zero.");
  if (!(config.dailyVolatility > 0 && config.dailyVolatility <= 0.1)) {
    problems.push("Daily volatility must be above 0 and at most 10%.");
  }
  if (config.segments.length === 0) problems.push("Add at least one market scenario.");
  const total = config.segments.reduce((sum, segment) => sum + Math.floor(segment.minutes), 0);
  if (total > MAX_MARKET_MINUTES) problems.push("The scenario plan is longer than 62 days.");
  for (const segment of config.segments) {
    if (!SCENARIO_KINDS.includes(segment.kind)) problems.push(`Unknown scenario: ${segment.kind}.`);
    if (!(segment.minutes >= 1)) problems.push("Each scenario must last at least one minute.");
    const strength = segment.strength ?? 1;
    if (!(strength >= 0.25 && strength <= 4)) {
      problems.push("Scenario strength must be between 0.25 and 4.");
    }
  }
  return problems;
}

/* ------------------------------------------------------------------------ */
/* The market                                                               */
/* ------------------------------------------------------------------------ */

/**
 * A generated market. Building it computes one-minute candles for the whole
 * plan (about 1.2 million random draws for two weeks, a few tens of
 * milliseconds); prices inside a minute are regenerated on demand from the
 * minute's own seed, so they are identical every time.
 */
export class SimulatedMarket {
  readonly config: MarketConfig;
  readonly totalMinutes: number;
  private readonly segments: PlannedSegment[];
  private readonly opens: Float64Array;
  private readonly candles: Candle[];

  constructor(config: MarketConfig) {
    const problems = validateMarketConfig(config);
    if (problems.length > 0) throw new Error(problems.join(" "));
    this.config = config;
    this.segments = planSegments(config);
    this.totalMinutes = this.segments.at(-1)?.endMinute ?? 0;
    this.opens = new Float64Array(this.totalMinutes + 1);
    this.candles = [];
    let price = config.startPrice;
    for (let minute = 0; minute < this.totalMinutes; minute += 1) {
      this.opens[minute] = price;
      const ticks = this.ticksFrom(minute, price);
      let high = price;
      let low = price;
      for (const tick of ticks) {
        if (tick > high) high = tick;
        if (tick < low) low = tick;
      }
      const close = ticks[ticks.length - 1] ?? price;
      this.candles.push({
        minute,
        open: roundPrice(price),
        high: roundPrice(high),
        low: roundPrice(low),
        close: roundPrice(close),
      });
      price = close;
    }
    this.opens[this.totalMinutes] = price;
  }

  get totalSeconds(): number {
    return this.totalMinutes * SECONDS_PER_MINUTE;
  }

  /** The scenario playing at a market minute. */
  segmentAt(minute: number): PlannedSegment | undefined {
    return this.segments.find(
      (segment) => minute >= segment.startMinute && minute < segment.endMinute,
    );
  }

  /** Each segment's kind and where it starts and ends, for reports and replays. */
  timeline(): Array<{ kind: ScenarioKind; startMinute: number; endMinute: number }> {
    return this.segments.map(({ kind, startMinute, endMinute }) => ({
      kind,
      startMinute,
      endMinute,
    }));
  }

  /** Mid price at a market second (rounded to cents). */
  midAt(second: number): number {
    const clamped = Math.min(Math.max(0, Math.floor(second)), this.totalSeconds);
    if (clamped >= this.totalSeconds) return roundPrice(this.opens[this.totalMinutes] ?? 0);
    const minute = Math.floor(clamped / SECONDS_PER_MINUTE);
    const offset = clamped % SECONDS_PER_MINUTE;
    if (offset === 0) return roundPrice(this.opens[minute] ?? 0);
    const ticks = this.ticksFrom(minute, this.opens[minute] ?? 0);
    return roundPrice(ticks[offset - 1] ?? 0);
  }

  /** Mid prices for every second of one market minute (60 values). */
  secondsOfMinute(minute: number): number[] {
    if (minute < 0 || minute >= this.totalMinutes) return [];
    const open = this.opens[minute] ?? 0;
    const ticks = this.ticksFrom(minute, open);
    return [roundPrice(open), ...ticks.slice(0, SECONDS_PER_MINUTE - 1).map(roundPrice)];
  }

  /** One-minute candles from `fromMinute` (inclusive) to `toMinute` (exclusive). */
  candlesBetween(fromMinute: number, toMinute: number): Candle[] {
    const from = Math.max(0, Math.floor(fromMinute));
    const to = Math.min(this.totalMinutes, Math.floor(toMinute));
    return from < to ? this.candles.slice(from, to) : [];
  }

  /**
   * Candles up to a market second, with the current minute only partly
   * formed: participants never see a price from the future.
   */
  candlesUpTo(second: number, count: number): Candle[] {
    const clamped = Math.min(Math.max(0, Math.floor(second)), this.totalSeconds);
    const minute = Math.floor(clamped / SECONDS_PER_MINUTE);
    const complete = this.candlesBetween(Math.max(0, minute - count + 1), minute);
    const offset = clamped % SECONDS_PER_MINUTE;
    if (minute >= this.totalMinutes || offset === 0) return complete.slice(-count);
    const seconds = this.secondsOfMinute(minute).slice(0, offset + 1);
    const partial: Candle = {
      minute,
      open: seconds[0] ?? 0,
      high: Math.max(...seconds),
      low: Math.min(...seconds),
      close: seconds[seconds.length - 1] ?? 0,
    };
    return [...complete, partial].slice(-count);
  }

  /** The 60 unrounded prices at the end of each second of a minute. */
  private ticksFrom(minute: number, open: number): number[] {
    const segment = this.segmentAt(minute);
    const regime = segment?.regime ?? regimeFor("normal", 1, () => 0.5);
    const random = randomForMinute(this.config.seed, minute);
    const sigma = (this.config.dailyVolatility * regime.volatility) / Math.sqrt(SECONDS_PER_DAY);
    const floor = this.config.startPrice * FLOOR_SHARE;
    const segmentSeconds = segment ? segment.minutes * SECONDS_PER_MINUTE : 1;
    const secondInSegment = segment ? (minute - segment.startMinute) * SECONDS_PER_MINUTE : 0;
    const driftSeconds = Math.max(1, Math.round(segmentSeconds * regime.driftWindow));
    const anchor = segment ? (this.opens[segment.startMinute] ?? open) : open;
    const ticks: number[] = [];
    let price = open;
    for (let second = 0; second < SECONDS_PER_MINUTE; second += 1) {
      const elapsed = secondInSegment + second;
      let change = sigma * normal(random);
      if (elapsed < driftSeconds) change += regime.segmentDrift / driftSeconds;
      if (regime.meanReversion > 0 && anchor > 0) {
        // Pull back towards the level where the range started.
        change -= regime.meanReversion * 0.002 * Math.log(price / anchor);
      }
      if (elapsed === 0 && regime.openingJump !== 0) change += regime.openingJump;
      price = Math.max(floor, price * Math.exp(change));
      ticks.push(price);
    }
    return ticks;
  }
}

/** Buy and sell prices around a mid price, with the admin's spread in dollars. */
export function quoteFromMid(mid: number, spread: number): { bid: number; ask: number } {
  const half = Math.max(0, spread) / 2;
  return { bid: roundPrice(mid - half), ask: roundPrice(mid + half) };
}

/** A fresh, hard-to-guess seed for a new competition. */
export function newMarketSeed(randomBytes: (size: number) => Uint8Array): string {
  return Array.from(randomBytes(24), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
