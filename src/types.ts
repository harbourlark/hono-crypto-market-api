export const ALL_EXCHANGES = [
  "hyperliquid",
  "binance",
  "bybit",
  "okx",
  "bitget",
  "kucoin",
  "gateio",
  "coinbase",
  "kraken",
  "htx",
] as const;

export type ExchangeId = (typeof ALL_EXCHANGES)[number];

export interface ExchangeMetadata {
  id: ExchangeId;
  name: string;
  marketFormat: string;
  sdk: string;
  capabilities: readonly string[];
}

export interface BookLevel {
  price: number;
  size: number;
}

export interface NormalizedOrderBook {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  bids: BookLevel[];
  asks: BookLevel[];
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadBps: number;
  latencyMs: number;
  timestampMs: number;
}

export interface ExchangeTicker {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadBps: number;
  latencyMs: number;
  timestampMs: number;
}

export interface ExchangeFailure {
  exchange: ExchangeId;
  message: string;
}

export interface MultiTickerSummary {
  symbol: string;
  requested: number;
  succeeded: number;
  failed: number;
  bestBidVenue: { exchange: ExchangeId; price: number } | null;
  bestAskVenue: { exchange: ExchangeId; price: number } | null;
  crossSpreadBps: number | null;
  tickers: ExchangeTicker[];
  errors: ExchangeFailure[];
  fetchedAt: string;
}

export const CANDLE_INTERVALS = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;

export type CandleInterval = (typeof CANDLE_INTERVALS)[number];

export interface Candle {
  exchange: ExchangeId;
  symbol: string;
  interval: CandleInterval;
  timestamp: number;
  isoTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface FetchCandlesOptions {
  exchange: ExchangeId;
  symbol: string;
  quote?: string;
  interval?: CandleInterval;
  limit?: number;
  testnet?: boolean;
}

export interface HyperliquidFundingSnapshot {
  coin: string;
  midPrice: number | null;
  markPrice: number;
  oraclePrice: number;
  fundingRate1h: number;
  fundingRateAnnualisedPct: number;
  openInterest: number;
  dayNotionalVolumeUsd: number;
}

export interface MarketApiOptions {
  /** Use Hyperliquid testnet for REST and WebSocket SSE routes. Default: false. */
  testnet?: boolean;
  /** Enable Hono request logger middleware. Default: false. */
  enableLogger?: boolean;
}

export function isExchangeId(value: string): value is ExchangeId {
  return (ALL_EXCHANGES as readonly string[]).includes(value);
}

export function isCandleInterval(value: string): value is CandleInterval {
  return (CANDLE_INTERVALS as readonly string[]).includes(value);
}
