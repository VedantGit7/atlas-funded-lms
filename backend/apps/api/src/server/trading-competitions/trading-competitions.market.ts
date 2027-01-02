import {
  buildWindows,
  totalMarketSeconds,
  type MarketHours,
  type MarketWindow,
} from "./engine/market-clock";
import type { ReplayContext } from "./engine/market-replay";
import type { QualificationRules } from "./engine/ranking";
import { SimulatedMarket, type ScenarioSegment } from "./engine/simulated-market";
import { openAccount, type AccountState, type CompetitionRules } from "./engine/trading-engine";
import type { CompetitionSettings } from "./trading-competitions.schemas";

/**
 * Turns a competition's saved settings into the running market: the market
 * hours, the generated gold prices, and the engine's rules.
 *
 * Generating two weeks of prices takes a few tens of milliseconds, so each
 * competition's market is kept in memory and rebuilt only when its settings
 * change. Every server process builds the identical market from the same
 * seed, so nothing about the market has to be shared between processes.
 */

export type CompetitionMarket = ReplayContext & {
  qualification: QualificationRules;
  totalSeconds: number;
};

type MarketInputs = {
  id: string;
  updatedAt: Date;
  seed: string;
  startsAt: Date;
  endsAt: Date;
  settings: Pick<CompetitionSettings, "marketHours" | "market" | "rules" | "qualification">;
};

const CACHE_LIMIT = 16;
const cache = new Map<string, CompetitionMarket>();

/** The admin's scenario plan, trimmed or topped up with normal trading to fill the market hours. */
export function fitScenarios(
  scenarios: CompetitionSettings["market"]["scenarios"],
  totalMinutes: number,
): ScenarioSegment[] {
  const fitted: ScenarioSegment[] = [];
  let used = 0;
  for (const scenario of scenarios) {
    if (used >= totalMinutes) break;
    const minutes = Math.min(scenario.minutes, totalMinutes - used);
    fitted.push({ kind: scenario.kind, minutes, strength: scenario.strength });
    used += minutes;
  }
  if (used < totalMinutes) fitted.push({ kind: "normal", minutes: totalMinutes - used });
  return fitted;
}

export function engineRules(
  settings: Pick<CompetitionSettings, "rules" | "market">,
): CompetitionRules {
  return { ...settings.rules, spread: settings.market.spread };
}

export function clockWindows(startsAt: Date, endsAt: Date, hours: MarketHours): MarketWindow[] {
  return buildWindows({ startsAt, endsAt, hours });
}

export function competitionMarket(inputs: MarketInputs): CompetitionMarket {
  const key = `${inputs.id}:${inputs.updatedAt.getTime()}`;
  const cached = cache.get(key);
  if (cached) {
    // Most recently used goes to the back.
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const windows = clockWindows(inputs.startsAt, inputs.endsAt, inputs.settings.marketHours);
  const totalSeconds = totalMarketSeconds(windows);
  const totalMinutes = Math.max(1, Math.ceil(totalSeconds / 60));
  const market = new SimulatedMarket({
    seed: inputs.seed,
    startPrice: inputs.settings.market.startPrice,
    dailyVolatility: inputs.settings.market.dailyVolatilityPercent / 100,
    segments: fitScenarios(inputs.settings.market.scenarios, totalMinutes),
  });
  const built: CompetitionMarket = {
    market,
    windows,
    rules: engineRules(inputs.settings),
    qualification: inputs.settings.qualification,
    totalSeconds,
  };
  for (const old of cache.keys()) {
    if (old.startsWith(`${inputs.id}:`)) cache.delete(old);
  }
  cache.set(key, built);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return built;
}

/**
 * What is stored in a participant's account_state: the engine's account, the
 * last market second it was brought up to, whether the competition's end has
 * been applied, and how many closed trades are already in the trades table.
 */
export type StoredAccount = {
  engine: AccountState;
  lastSecond: number;
  finished: boolean;
  recordedTrades: number;
};

export function newStoredAccount(
  rules: CompetitionRules,
  second: number,
  day: number,
): StoredAccount {
  return {
    engine: openAccount(rules, { second, day }),
    lastSecond: second,
    finished: false,
    recordedTrades: 0,
  };
}

/** Behaviour events kept per account (the oldest drop off). */
export const MAX_EVENTS = 500;

export function trimEvents(state: AccountState): AccountState {
  return state.events.length > MAX_EVENTS
    ? { ...state, events: state.events.slice(-MAX_EVENTS) }
    : state;
}
