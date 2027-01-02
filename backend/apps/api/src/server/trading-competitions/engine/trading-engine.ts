/**
 * The competition trading engine: one participant's virtual account.
 *
 * Every function is pure: it takes the account as it stands and returns the
 * new account, so the server can keep accounts in the database, replay them,
 * and test them without a clock. Prices always come from the simulated market
 * on the server (never from the browser): buys fill at the ask, sells at the
 * bid, and a stop that the market jumps over fills at the first price
 * available after the jump.
 *
 * Gold is quoted per ounce; one lot is 100 ounces.
 */

import { roundPrice } from "./simulated-market";

export const OUNCES_PER_LOT = 100;
export const LOT_STEP = 0.01;

export type Side = "buy" | "sell";

export type Quote = { bid: number; ask: number };

/** Where the engine is in time: the market second and the trading day. */
export type Moment = { second: number; day: number };

export type LossAction = "pause_day" | "remove_from_ranking" | "disqualify";

/**
 * The admin's rules for one competition. A null value means the rule is off.
 * Percentages are whole numbers (5 = 5%).
 */
export type CompetitionRules = {
  startingBalance: number;
  leverage: number;
  /** Dollars between the buy and sell price. */
  spread: number;
  /** Dollars charged per lot when a trade opens. */
  commissionPerLot: number;
  maxLotsPerTrade: number | null;
  maxTotalLots: number | null;
  maxOpenPositions: number | null;
  maxTradesPerDay: number | null;
  maxOrdersPerMinute: number | null;
  /** Trades closed sooner than this do not count towards trade minimums. */
  minHoldSeconds: number | null;
  stopLossRequired: boolean;
  takeProfitRequired: boolean;
  maxRiskPerTradePercent: number | null;
  allowHedging: boolean;
  /** When false, every position closes before each market break. */
  holdThroughBreaks: boolean;
  noteRequired: boolean;
  dailyLossPercent: number | null;
  dailyLossAction: LossAction;
  overallLossPercent: number | null;
  /** "static": measured from the starting balance; "trailing": from the highest equity. */
  overallLossMode: "static" | "trailing";
  overallLossAction: LossAction;
  /** Equity at or below this share of used margin closes every position. */
  stopOutLevelPercent: number;
};

export const DEFAULT_RULES: CompetitionRules = {
  startingBalance: 10_000,
  leverage: 20,
  spread: 0.3,
  commissionPerLot: 0,
  maxLotsPerTrade: 1,
  maxTotalLots: 3,
  maxOpenPositions: 3,
  maxTradesPerDay: 20,
  maxOrdersPerMinute: 10,
  minHoldSeconds: null,
  stopLossRequired: true,
  takeProfitRequired: false,
  maxRiskPerTradePercent: 2,
  allowHedging: false,
  holdThroughBreaks: true,
  noteRequired: false,
  dailyLossPercent: 5,
  dailyLossAction: "pause_day",
  overallLossPercent: 10,
  overallLossMode: "static",
  overallLossAction: "remove_from_ranking",
  stopOutLevelPercent: 50,
};

export type AccountStatus = "active" | "paused_for_day" | "removed_from_ranking" | "disqualified";

export type Position = {
  id: string;
  side: Side;
  lots: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: number;
  openedDay: number;
  note: string | null;
};

export type CloseReason =
  | "manual"
  | "stop_loss"
  | "take_profit"
  | "daily_loss_limit"
  | "overall_loss_limit"
  | "stop_out"
  | "market_break"
  | "competition_end";

export type ClosedTrade = Position & {
  exitPrice: number;
  closedAt: number;
  closedDay: number;
  /** Profit or loss in dollars, after commission. */
  profit: number;
  reason: CloseReason;
};

export type RuleBreak = {
  rule: "daily_loss_limit" | "overall_loss_limit" | "stop_out";
  at: number;
  day: number;
  action: LossAction | "closed_positions";
};

/** Things the learner did, kept for the behaviour report. */
export type AccountEvent =
  | { type: "order_rejected"; at: number; code: RejectCode; side: Side; lots: number }
  | {
      type: "stop_moved";
      at: number;
      positionId: string;
      from: number | null;
      to: number | null;
      /** True when the new stop risks more than the old one. */
      wider: boolean;
    }
  | {
      type: "target_moved";
      at: number;
      positionId: string;
      from: number | null;
      to: number | null;
    };

export type DayResult = { day: number; startEquity: number; endEquity: number };

export type AccountState = {
  startingBalance: number;
  /** Cash after closed trades and commission. */
  balance: number;
  positions: Position[];
  closedTrades: ClosedTrade[];
  status: AccountStatus;
  day: number;
  dayStartEquity: number;
  tradesToday: number;
  /** Market seconds of recent orders, for the order-speed rule. */
  recentOrders: number[];
  peakEquity: number;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  days: DayResult[];
  ruleBreaks: RuleBreak[];
  events: AccountEvent[];
  nextId: number;
};

export function openAccount(rules: CompetitionRules, moment: Moment): AccountState {
  return {
    startingBalance: rules.startingBalance,
    balance: rules.startingBalance,
    positions: [],
    closedTrades: [],
    status: "active",
    day: moment.day,
    dayStartEquity: rules.startingBalance,
    tradesToday: 0,
    recentOrders: [],
    peakEquity: rules.startingBalance,
    maxDrawdown: 0,
    maxDrawdownPercent: 0,
    days: [],
    ruleBreaks: [],
    events: [],
    nextId: 1,
  };
}

/* ------------------------------------------------------------------------ */
/* Money                                                                    */
/* ------------------------------------------------------------------------ */

function money(value: number): number {
  return Math.round(value * 100) / 100;
}

function direction(side: Side): 1 | -1 {
  return side === "buy" ? 1 : -1;
}

/** The price a position would close at now: buys sell at the bid, sells buy at the ask. */
export function exitPriceFor(side: Side, quote: Quote): number {
  return side === "buy" ? quote.bid : quote.ask;
}

export function entryPriceFor(side: Side, quote: Quote): number {
  return side === "buy" ? quote.ask : quote.bid;
}

export function positionProfit(position: Position, exitPrice: number): number {
  return money(
    (exitPrice - position.entryPrice) * direction(position.side) * OUNCES_PER_LOT * position.lots,
  );
}

export function equityOf(state: AccountState, quote: Quote): number {
  const open = state.positions.reduce(
    (sum, position) => sum + positionProfit(position, exitPriceFor(position.side, quote)),
    0,
  );
  return money(state.balance + open);
}

export function usedMargin(state: AccountState, rules: CompetitionRules): number {
  return money(
    state.positions.reduce(
      (sum, position) =>
        sum + (position.entryPrice * OUNCES_PER_LOT * position.lots) / rules.leverage,
      0,
    ),
  );
}

function marginFor(price: number, lots: number, rules: CompetitionRules): number {
  return (price * OUNCES_PER_LOT * lots) / rules.leverage;
}

/** Dollars lost if the stop is hit, before any gap. */
export function riskAtStop(side: Side, entryPrice: number, stopLoss: number, lots: number): number {
  return money(Math.max(0, (entryPrice - stopLoss) * direction(side)) * OUNCES_PER_LOT * lots);
}

/* ------------------------------------------------------------------------ */
/* Orders                                                                   */
/* ------------------------------------------------------------------------ */

export type RejectCode =
  | "account_paused"
  | "account_disqualified"
  | "market_closed"
  | "invalid_size"
  | "lot_limit"
  | "total_lot_limit"
  | "open_position_limit"
  | "daily_trade_limit"
  | "order_speed_limit"
  | "stop_loss_required"
  | "take_profit_required"
  | "invalid_stop_loss"
  | "invalid_take_profit"
  | "risk_limit"
  | "hedging_not_allowed"
  | "note_required"
  | "insufficient_margin"
  | "position_not_found";

export const REJECT_MESSAGES: Record<RejectCode, string> = {
  account_paused: "You reached today's loss limit. Trading opens again tomorrow.",
  account_disqualified: "This account can no longer trade in the competition.",
  market_closed: "The market is closed right now.",
  invalid_size: "Enter a size of at least 0.01 lots, in steps of 0.01.",
  lot_limit: "That is more lots than one trade may have in this competition.",
  total_lot_limit: "That would take your open lots above this competition's limit.",
  open_position_limit: "You already have the most open trades this competition allows.",
  daily_trade_limit: "You have used all of today's trades.",
  order_speed_limit: "Too many orders in the last minute. Wait a moment and try again.",
  stop_loss_required: "Set a stop loss: this competition requires one on every trade.",
  take_profit_required: "Set a take profit: this competition requires one on every trade.",
  invalid_stop_loss: "The stop loss must be below the price for a buy and above it for a sell.",
  invalid_take_profit: "The take profit must be above the price for a buy and below it for a sell.",
  risk_limit: "The loss at your stop would be more than this competition allows per trade.",
  hedging_not_allowed: "This competition does not allow buying and selling at the same time.",
  note_required: "Write a short reason for this trade before placing it.",
  insufficient_margin: "You do not have enough free margin for this size.",
  position_not_found: "That trade is no longer open.",
};

export type OrderRequest = {
  side: Side;
  lots: number;
  stopLoss: number | null;
  takeProfit: number | null;
  note: string | null;
};

export type EngineResult =
  | { ok: true; state: AccountState }
  | { ok: false; code: RejectCode; message: string; state: AccountState };

function reject(
  state: AccountState,
  code: RejectCode,
  at: number,
  order?: OrderRequest,
): EngineResult {
  const events: AccountEvent[] = order
    ? [...state.events, { type: "order_rejected", at, code, side: order.side, lots: order.lots }]
    : state.events;
  return { ok: false, code, message: REJECT_MESSAGES[code], state: { ...state, events } };
}

function isValidLots(lots: number): boolean {
  if (!(lots >= LOT_STEP)) return false;
  const steps = lots / LOT_STEP;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

function stopIsValid(side: Side, reference: number, stop: number): boolean {
  return side === "buy" ? stop < reference : stop > reference;
}

function targetIsValid(side: Side, reference: number, target: number): boolean {
  return side === "buy" ? target > reference : target < reference;
}

/**
 * Places a market order. `quote` is null while the market is closed or paused.
 * Call `advance` with the same moment first, so loss limits and the trading
 * day are up to date.
 */
export function placeOrder(
  state: AccountState,
  rules: CompetitionRules,
  order: OrderRequest,
  quote: Quote | null,
  moment: Moment,
): EngineResult {
  const at = moment.second;
  if (state.status === "disqualified") return reject(state, "account_disqualified", at, order);
  if (state.status === "paused_for_day") return reject(state, "account_paused", at, order);
  if (!quote) return reject(state, "market_closed", at, order);
  const lots = Math.round(order.lots * 100) / 100;
  if (!isValidLots(order.lots)) return reject(state, "invalid_size", at, order);
  if (rules.maxLotsPerTrade !== null && lots > rules.maxLotsPerTrade) {
    return reject(state, "lot_limit", at, order);
  }
  const openLots = state.positions.reduce((sum, position) => sum + position.lots, 0);
  if (rules.maxTotalLots !== null && openLots + lots > rules.maxTotalLots + 1e-9) {
    return reject(state, "total_lot_limit", at, order);
  }
  if (rules.maxOpenPositions !== null && state.positions.length >= rules.maxOpenPositions) {
    return reject(state, "open_position_limit", at, order);
  }
  if (rules.maxTradesPerDay !== null && state.tradesToday >= rules.maxTradesPerDay) {
    return reject(state, "daily_trade_limit", at, order);
  }
  const recentOrders = state.recentOrders.filter((second) => second > at - 60);
  if (rules.maxOrdersPerMinute !== null && recentOrders.length >= rules.maxOrdersPerMinute) {
    return reject(state, "order_speed_limit", at, order);
  }
  const note = order.note?.trim() ? order.note.trim() : null;
  if (rules.noteRequired && !note) return reject(state, "note_required", at, order);
  if (!rules.allowHedging && state.positions.some((position) => position.side !== order.side)) {
    return reject(state, "hedging_not_allowed", at, order);
  }

  const entryPrice = entryPriceFor(order.side, quote);
  const exitNow = exitPriceFor(order.side, quote);
  const needsStop = rules.stopLossRequired || rules.maxRiskPerTradePercent !== null;
  if (order.stopLoss === null && needsStop) return reject(state, "stop_loss_required", at, order);
  if (order.stopLoss !== null && !stopIsValid(order.side, exitNow, order.stopLoss)) {
    return reject(state, "invalid_stop_loss", at, order);
  }
  if (order.takeProfit === null && rules.takeProfitRequired) {
    return reject(state, "take_profit_required", at, order);
  }
  if (order.takeProfit !== null && !targetIsValid(order.side, exitNow, order.takeProfit)) {
    return reject(state, "invalid_take_profit", at, order);
  }
  const equity = equityOf(state, quote);
  if (rules.maxRiskPerTradePercent !== null && order.stopLoss !== null) {
    const risk = riskAtStop(order.side, entryPrice, order.stopLoss, lots);
    if (risk > (equity * rules.maxRiskPerTradePercent) / 100 + 1e-9) {
      return reject(state, "risk_limit", at, order);
    }
  }
  const commission = money(rules.commissionPerLot * lots);
  const freeMargin = equity - usedMargin(state, rules) - commission;
  if (marginFor(entryPrice, lots, rules) > freeMargin) {
    return reject(state, "insufficient_margin", at, order);
  }

  const position: Position = {
    id: `p${state.nextId}`,
    side: order.side,
    lots,
    entryPrice,
    stopLoss: order.stopLoss === null ? null : roundPrice(order.stopLoss),
    takeProfit: order.takeProfit === null ? null : roundPrice(order.takeProfit),
    openedAt: at,
    openedDay: moment.day,
    note,
  };
  return {
    ok: true,
    state: {
      ...state,
      balance: money(state.balance - commission),
      positions: [...state.positions, position],
      tradesToday: state.tradesToday + 1,
      recentOrders: [...recentOrders, at],
      nextId: state.nextId + 1,
    },
  };
}

function closeOne(
  state: AccountState,
  position: Position,
  exitPrice: number,
  moment: Moment,
  reason: CloseReason,
): AccountState {
  const profit = positionProfit(position, exitPrice);
  const trade: ClosedTrade = {
    ...position,
    exitPrice,
    closedAt: moment.second,
    closedDay: moment.day,
    profit,
    reason,
  };
  return {
    ...state,
    balance: money(state.balance + profit),
    positions: state.positions.filter((open) => open.id !== position.id),
    closedTrades: [...state.closedTrades, trade],
  };
}

export function closePosition(
  state: AccountState,
  positionId: string,
  quote: Quote | null,
  moment: Moment,
): EngineResult {
  const position = state.positions.find((open) => open.id === positionId);
  if (!position) return reject(state, "position_not_found", moment.second);
  if (!quote) return reject(state, "market_closed", moment.second);
  return {
    ok: true,
    state: closeOne(state, position, exitPriceFor(position.side, quote), moment, "manual"),
  };
}

/** Closes every open position at the current price (market break, end, or a limit). */
export function closeAllPositions(
  state: AccountState,
  quote: Quote,
  moment: Moment,
  reason: CloseReason,
): AccountState {
  let next = state;
  for (const position of state.positions) {
    next = closeOne(next, position, exitPriceFor(position.side, quote), moment, reason);
  }
  return next;
}

/** Changes a position's stop loss and take profit. */
export function modifyPosition(
  state: AccountState,
  rules: CompetitionRules,
  positionId: string,
  change: { stopLoss: number | null; takeProfit: number | null },
  quote: Quote | null,
  moment: Moment,
): EngineResult {
  const position = state.positions.find((open) => open.id === positionId);
  if (!position) return reject(state, "position_not_found", moment.second);
  if (!quote) return reject(state, "market_closed", moment.second);
  if (state.status === "disqualified") return reject(state, "account_disqualified", moment.second);
  const reference = exitPriceFor(position.side, quote);
  if (change.stopLoss === null && rules.stopLossRequired) {
    return reject(state, "stop_loss_required", moment.second);
  }
  if (change.stopLoss !== null && !stopIsValid(position.side, reference, change.stopLoss)) {
    return reject(state, "invalid_stop_loss", moment.second);
  }
  if (change.takeProfit === null && rules.takeProfitRequired) {
    return reject(state, "take_profit_required", moment.second);
  }
  if (change.takeProfit !== null && !targetIsValid(position.side, reference, change.takeProfit)) {
    return reject(state, "invalid_take_profit", moment.second);
  }
  const stopLoss = change.stopLoss === null ? null : roundPrice(change.stopLoss);
  const takeProfit = change.takeProfit === null ? null : roundPrice(change.takeProfit);
  const events = [...state.events];
  if (stopLoss !== position.stopLoss) {
    const oldRisk =
      position.stopLoss === null
        ? Number.POSITIVE_INFINITY
        : riskAtStop(position.side, position.entryPrice, position.stopLoss, position.lots);
    const newRisk =
      stopLoss === null
        ? Number.POSITIVE_INFINITY
        : riskAtStop(position.side, position.entryPrice, stopLoss, position.lots);
    events.push({
      type: "stop_moved",
      at: moment.second,
      positionId,
      from: position.stopLoss,
      to: stopLoss,
      wider: newRisk > oldRisk,
    });
  }
  if (takeProfit !== position.takeProfit) {
    events.push({
      type: "target_moved",
      at: moment.second,
      positionId,
      from: position.takeProfit,
      to: takeProfit,
    });
  }
  return {
    ok: true,
    state: {
      ...state,
      positions: state.positions.map((open) =>
        open.id === positionId ? { ...open, stopLoss, takeProfit } : open,
      ),
      events,
    },
  };
}

/* ------------------------------------------------------------------------ */
/* Time passing                                                             */
/* ------------------------------------------------------------------------ */

function applyLossAction(status: AccountStatus, action: LossAction): AccountStatus {
  if (status === "disqualified" || action === "disqualify") return "disqualified";
  if (status === "removed_from_ranking" || action === "remove_from_ranking") {
    return "removed_from_ranking";
  }
  return "paused_for_day";
}

/**
 * Moves the account to a new market moment: starts a new trading day if one
 * began, fills stops and targets the price reached, enforces loss limits and
 * stop-out, and tracks the highest equity and the worst drawdown.
 */
export function advance(
  state: AccountState,
  rules: CompetitionRules,
  quote: Quote,
  moment: Moment,
): AccountState {
  let next = state;

  if (moment.day > next.day) {
    const equity = equityOf(next, quote);
    next = {
      ...next,
      days: [...next.days, { day: next.day, startEquity: next.dayStartEquity, endEquity: equity }],
      day: moment.day,
      dayStartEquity: equity,
      tradesToday: 0,
      status: next.status === "paused_for_day" ? "active" : next.status,
    };
  }

  // Stops and targets. A buy closes at the bid, a sell at the ask; if the
  // price jumped past the level, the trade fills at the price now.
  for (const position of next.positions) {
    const price = exitPriceFor(position.side, quote);
    const up = position.side === "buy";
    const stopHit =
      position.stopLoss !== null && (up ? price <= position.stopLoss : price >= position.stopLoss);
    const targetHit =
      position.takeProfit !== null &&
      (up ? price >= position.takeProfit : price <= position.takeProfit);
    if (stopHit) {
      const fill = up
        ? Math.min(price, position.stopLoss ?? price)
        : Math.max(price, position.stopLoss ?? price);
      next = closeOne(next, position, fill, moment, "stop_loss");
    } else if (targetHit) {
      // A target is a limit order: it never fills worse than its level.
      next = closeOne(next, position, position.takeProfit ?? price, moment, "take_profit");
    }
  }

  let equity = equityOf(next, quote);

  // Stop-out: not enough equity left to carry the open trades.
  const margin = usedMargin(next, rules);
  if (margin > 0 && equity <= (margin * rules.stopOutLevelPercent) / 100) {
    next = closeAllPositions(next, quote, moment, "stop_out");
    next = {
      ...next,
      ruleBreaks: [
        ...next.ruleBreaks,
        { rule: "stop_out", at: moment.second, day: moment.day, action: "closed_positions" },
      ],
    };
    equity = equityOf(next, quote);
  }

  if (rules.dailyLossPercent !== null && next.status !== "disqualified") {
    const limit = (next.dayStartEquity * rules.dailyLossPercent) / 100;
    const alreadyBroken = next.ruleBreaks.some(
      (item) => item.rule === "daily_loss_limit" && item.day === moment.day,
    );
    if (!alreadyBroken && next.dayStartEquity - equity >= limit) {
      next = closeAllPositions(next, quote, moment, "daily_loss_limit");
      next = {
        ...next,
        status: applyLossAction(next.status, rules.dailyLossAction),
        ruleBreaks: [
          ...next.ruleBreaks,
          {
            rule: "daily_loss_limit",
            at: moment.second,
            day: moment.day,
            action: rules.dailyLossAction,
          },
        ],
      };
      equity = equityOf(next, quote);
    }
  }

  if (rules.overallLossPercent !== null && next.status !== "disqualified") {
    const base = rules.overallLossMode === "trailing" ? next.peakEquity : next.startingBalance;
    const floor = base * (1 - rules.overallLossPercent / 100);
    const alreadyBroken = next.ruleBreaks.some((item) => item.rule === "overall_loss_limit");
    if (!alreadyBroken && equity <= floor) {
      next = closeAllPositions(next, quote, moment, "overall_loss_limit");
      next = {
        ...next,
        status: applyLossAction(next.status, rules.overallLossAction),
        ruleBreaks: [
          ...next.ruleBreaks,
          {
            rule: "overall_loss_limit",
            at: moment.second,
            day: moment.day,
            action: rules.overallLossAction,
          },
        ],
      };
      equity = equityOf(next, quote);
    }
  }

  const peakEquity = Math.max(next.peakEquity, equity);
  const drawdown = money(peakEquity - equity);
  const drawdownPercent = peakEquity > 0 ? (drawdown / peakEquity) * 100 : 0;
  return {
    ...next,
    peakEquity,
    maxDrawdown: Math.max(next.maxDrawdown, drawdown),
    maxDrawdownPercent: Math.max(next.maxDrawdownPercent, drawdownPercent),
  };
}

/** Ends the competition for this account: closes everything at one price and records the last day. */
export function finishAccount(state: AccountState, quote: Quote, moment: Moment): AccountState {
  const closed = closeAllPositions(state, quote, moment, "competition_end");
  const equity = equityOf(closed, quote);
  return {
    ...closed,
    days: [
      ...closed.days,
      { day: closed.day, startEquity: closed.dayStartEquity, endEquity: equity },
    ],
  };
}
