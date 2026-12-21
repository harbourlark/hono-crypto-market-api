import type {
  Candle,
  ExchangeId,
  HyperliquidFundingSnapshot,
  MultiTickerSummary,
  NormalizedOrderBook,
} from "./types.js";

export interface OrderBookImbalanceReport {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  levelsAnalysed: number;
  bidVolume: number;
  askVolume: number;
  bidNotional: number;
  askNotional: number;
  imbalanceRatio: number;
  notionalImbalanceRatio: number;
  midPrice: number;
  spreadBps: number;
}

export interface CrossExchangeSpreadReport {
  symbol: string;
  requested: number;
  succeeded: number;
  failed: number;
  medianMidPrice: number | null;
  minMidPrice: number | null;
  maxMidPrice: number | null;
  midDispersionBps: number | null;
  crossSpreadBps: number | null;
  bestBidVenue: { exchange: ExchangeId; price: number } | null;
  bestAskVenue: { exchange: ExchangeId; price: number } | null;
  tightestVenue: { exchange: ExchangeId; spreadBps: number } | null;
  widestVenue: { exchange: ExchangeId; spreadBps: number } | null;
}

export interface CandleSummaryReport {
  count: number;
  exchange: ExchangeId | null;
  symbol: string | null;
  interval: Candle["interval"] | null;
  firstTimestamp: number | null;
  lastTimestamp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  periodReturnPct: number | null;
  totalVolume: number;
  vwap: number | null;
  averageRangeBps: number | null;
}

export interface HyperliquidFundingExtremesReport {
  count: number;
  highestPositive: HyperliquidFundingSnapshot[];
  mostNegative: HyperliquidFundingSnapshot[];
  highestOpenInterest: HyperliquidFundingSnapshot[];
  medianAnnualisedPct: number | null;
  totalDayNotionalVolumeUsd: number;
}

function round(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeOrderBookImbalance(
  book: NormalizedOrderBook,
  levels = 10,
): OrderBookImbalanceReport {
  const safeLevels = Math.max(1, Math.floor(levels));
  const bids = book.bids.slice(0, safeLevels);
  const asks = book.asks.slice(0, safeLevels);

  let bidVolume = 0;
  let bidNotional = 0;
  for (const level of bids) {
    bidVolume += level.size;
    bidNotional += level.price * level.size;
  }

  let askVolume = 0;
  let askNotional = 0;
  for (const level of asks) {
    askVolume += level.size;
    askNotional += level.price * level.size;
  }

  const totalVolume = bidVolume + askVolume;
  const totalNotional = bidNotional + askNotional;

  const imbalanceRatio = totalVolume > 0 ? (bidVolume - askVolume) / totalVolume : 0;
  const notionalImbalanceRatio =
    totalNotional > 0 ? (bidNotional - askNotional) / totalNotional : 0;

  return {
    exchange: book.exchange,
    market: book.market,
    symbol: book.symbol,
    levelsAnalysed: Math.max(bids.length, asks.length),
    bidVolume: round(bidVolume, 6),
    askVolume: round(askVolume, 6),
    bidNotional: round(bidNotional, 2),
    askNotional: round(askNotional, 2),
    imbalanceRatio: round(imbalanceRatio, 6),
    notionalImbalanceRatio: round(notionalImbalanceRatio, 6),
    midPrice: book.midPrice,
    spreadBps: book.spreadBps,
  };
}

export function summariseCrossExchangeSpread(
  summary: MultiTickerSummary,
): CrossExchangeSpreadReport {
  const mids = summary.tickers
    .map((t) => t.midPrice)
    .filter((v) => Number.isFinite(v) && v > 0);
  const medMid = median(mids);
  const minMid = mids.length > 0 ? Math.min(...mids) : null;
  const maxMid = mids.length > 0 ? Math.max(...mids) : null;
  const midDispersionBps =
    medMid !== null && minMid !== null && maxMid !== null && medMid > 0
      ? round(((maxMid - minMid) / medMid) * 10_000, 4)
      : null;

  let tightestVenue: { exchange: ExchangeId; spreadBps: number } | null = null;
  let widestVenue: { exchange: ExchangeId; spreadBps: number } | null = null;

  for (const ticker of summary.tickers) {
    if (!Number.isFinite(ticker.spreadBps)) continue;
    if (tightestVenue === null || ticker.spreadBps < tightestVenue.spreadBps) {
      tightestVenue = { exchange: ticker.exchange, spreadBps: ticker.spreadBps };
    }
    if (widestVenue === null || ticker.spreadBps > widestVenue.spreadBps) {
      widestVenue = { exchange: ticker.exchange, spreadBps: ticker.spreadBps };
    }
  }

  return {
    symbol: summary.symbol,
    requested: summary.requested,
    succeeded: summary.succeeded,
    failed: summary.failed,
    medianMidPrice: medMid !== null ? round(medMid, 6) : null,
    minMidPrice: minMid !== null ? round(minMid, 6) : null,
    maxMidPrice: maxMid !== null ? round(maxMid, 6) : null,
    midDispersionBps,
    crossSpreadBps: summary.crossSpreadBps,
    bestBidVenue: summary.bestBidVenue,
    bestAskVenue: summary.bestAskVenue,
    tightestVenue,
    widestVenue,
  };
}

export function summariseCandles(candles: readonly Candle[]): CandleSummaryReport {
  if (candles.length === 0) {
    return {
      count: 0,
      exchange: null,
      symbol: null,
      interval: null,
      firstTimestamp: null,
      lastTimestamp: null,
      open: null,
      high: null,
      low: null,
      close: null,
      periodReturnPct: null,
      totalVolume: 0,
      vwap: null,
      averageRangeBps: null,
    };
  }

  const ordered = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  const first = ordered[0];
  const last = ordered[ordered.length - 1];

  let high = -Infinity;
  let low = Infinity;
  let totalVolume = 0;
  let weightedPriceSum = 0;
  let rangeBpsSum = 0;
  let rangeCount = 0;

  for (const bar of ordered) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
    const typical = (bar.high + bar.low + bar.close) / 3;
    if (Number.isFinite(bar.volume) && bar.volume > 0) {
      totalVolume += bar.volume;
      weightedPriceSum += typical * bar.volume;
    }
    if (bar.open > 0) {
      rangeBpsSum += ((bar.high - bar.low) / bar.open) * 10_000;
      rangeCount += 1;
    }
  }

  const periodReturnPct =
    first.open > 0 ? round(((last.close - first.open) / first.open) * 100, 4) : null;
  const vwap = totalVolume > 0 ? round(weightedPriceSum / totalVolume, 6) : null;
  const averageRangeBps = rangeCount > 0 ? round(rangeBpsSum / rangeCount, 4) : null;

  return {
    count: ordered.length,
    exchange: first.exchange,
    symbol: first.symbol,
    interval: first.interval,
    firstTimestamp: first.timestamp,
    lastTimestamp: last.timestamp,
    open: first.open,
    high,
    low,
    close: last.close,
    periodReturnPct,
    totalVolume: round(totalVolume, 6),
    vwap,
    averageRangeBps,
  };
}

export function rankHyperliquidFundingExtremes(
  snapshots: readonly HyperliquidFundingSnapshot[],
  topN = 5,
): HyperliquidFundingExtremesReport {
  const safeTopN = Math.max(1, Math.floor(topN));
  const highestPositive = [...snapshots]
    .sort((a, b) => b.fundingRateAnnualisedPct - a.fundingRateAnnualisedPct)
    .slice(0, safeTopN);
  const mostNegative = [...snapshots]
    .sort((a, b) => a.fundingRateAnnualisedPct - b.fundingRateAnnualisedPct)
    .slice(0, safeTopN);
  const highestOpenInterest = [...snapshots]
    .sort((a, b) => b.openInterest - a.openInterest)
    .slice(0, safeTopN);

  const annualisedValues = snapshots
    .map((s) => s.fundingRateAnnualisedPct)
    .filter((v) => Number.isFinite(v));
  const med = median(annualisedValues);
  const totalDayNotionalVolumeUsd = snapshots.reduce(
    (sum, s) => sum + (Number.isFinite(s.dayNotionalVolumeUsd) ? s.dayNotionalVolumeUsd : 0),
    0,
  );

  return {
    count: snapshots.length,
    highestPositive,
    mostNegative,
    highestOpenInterest,
    medianAnnualisedPct: med !== null ? round(med, 4) : null,
    totalDayNotionalVolumeUsd: round(totalDayNotionalVolumeUsd, 2),
  };
}
