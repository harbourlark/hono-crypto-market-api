import test from "node:test";
import assert from "node:assert/strict";
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCandles,
  summariseCrossExchangeSpread,
} from "../dist/analytics.js";
import { createCryptoMarketApp } from "../dist/app.js";

test("computeOrderBookImbalance calculates bid/ask volume, notional, and imbalance ratios", () => {
  const book = {
    exchange: "hyperliquid",
    market: "BTC-PERP",
    symbol: "BTC",
    bids: [
      { price: 100_000, size: 3 },
      { price: 99_990, size: 2 },
      { price: 99_980, size: 5 },
    ],
    asks: [
      { price: 100_010, size: 1 },
      { price: 100_020, size: 1 },
      { price: 100_030, size: 8 },
    ],
    bestBid: 100_000,
    bestAsk: 100_010,
    midPrice: 100_005,
    spreadBps: 1.0,
    latencyMs: 12,
    timestampMs: 1_700_000_000_000,
  };

  const top2 = computeOrderBookImbalance(book, 2);
  assert.equal(top2.levelsAnalysed, 2);
  assert.equal(top2.bidVolume, 5);
  assert.equal(top2.askVolume, 2);
  assert.ok(top2.imbalanceRatio > 0.42 && top2.imbalanceRatio < 0.43);
  assert.ok(top2.notionalImbalanceRatio > 0.42 && top2.notionalImbalanceRatio < 0.43);
  assert.equal(top2.midPrice, 100_005);
});

test("computeOrderBookImbalance handles empty order book gracefully", () => {
  const emptyBook = {
    exchange: "binance",
    market: "BTCUSDT",
    symbol: "BTC",
    bids: [],
    asks: [],
    bestBid: 0,
    bestAsk: 0,
    midPrice: 0,
    spreadBps: 0,
    latencyMs: 5,
    timestampMs: 1_700_000_000_000,
  };
  const report = computeOrderBookImbalance(emptyBook, 5);
  assert.equal(report.levelsAnalysed, 0);
  assert.equal(report.imbalanceRatio, 0);
  assert.equal(report.notionalImbalanceRatio, 0);
});

test("summariseCrossExchangeSpread computes median mid, dispersion bps, and tightest/widest venues", () => {
  const summary = {
    symbol: "BTC",
    requested: 4,
    succeeded: 3,
    failed: 1,
    bestBidVenue: { exchange: "hyperliquid", price: 100_010 },
    bestAskVenue: { exchange: "okx", price: 100_005 },
    crossSpreadBps: -0.5,
    tickers: [
      {
        exchange: "hyperliquid",
        market: "BTC-PERP",
        symbol: "BTC",
        bestBid: 100_010,
        bestAsk: 100_020,
        midPrice: 100_015,
        spreadBps: 1.0,
        latencyMs: 18,
        timestampMs: 1_700_000_000_000,
      },
      {
        exchange: "okx",
        market: "BTC-USDT",
        symbol: "BTC",
        bestBid: 99_995,
        bestAsk: 100_005,
        midPrice: 100_000,
        spreadBps: 1.0,
        latencyMs: 22,
        timestampMs: 1_700_000_000_000,
      },
      {
        exchange: "kraken",
        market: "XBTUSD",
        symbol: "BTC",
        bestBid: 99_950,
        bestAsk: 100_030,
        midPrice: 99_990,
        spreadBps: 8.0,
        latencyMs: 31,
        timestampMs: 1_700_000_000_000,
      },
    ],
    errors: [{ exchange: "binance", message: "geo-restricted" }],
    fetchedAt: "2026-12-21T23:30:00.000Z",
  };

  const report = summariseCrossExchangeSpread(summary);
  assert.equal(report.medianMidPrice, 100_000);
  assert.equal(report.minMidPrice, 99_990);
  assert.equal(report.maxMidPrice, 100_015);
  assert.equal(report.midDispersionBps, 2.5);
  assert.equal(report.tightestVenue?.exchange, "hyperliquid");
  assert.equal(report.widestVenue?.exchange, "kraken");
});

test("summariseCandles sorts ascending and computes return %, VWAP, and average range bps", () => {
  const candles = [
    {
      exchange: "hyperliquid",
      symbol: "ETH",
      interval: "1h",
      timestamp: 2000,
      isoTime: "2026-12-21T01:00:00.000Z",
      open: 3100,
      high: 3200,
      low: 3050,
      close: 3150,
      volume: 20,
    },
    {
      exchange: "hyperliquid",
      symbol: "ETH",
      interval: "1h",
      timestamp: 1000,
      isoTime: "2026-12-21T00:00:00.000Z",
      open: 3000,
      high: 3120,
      low: 2980,
      close: 3100,
      volume: 10,
    },
  ];

  const report = summariseCandles(candles);
  assert.equal(report.count, 2);
  assert.equal(report.open, 3000);
  assert.equal(report.close, 3150);
  assert.equal(report.high, 3200);
  assert.equal(report.low, 2980);
  assert.equal(report.periodReturnPct, 5);
  assert.equal(report.totalVolume, 30);
  assert.ok(report.vwap !== null && report.vwap > 3080 && report.vwap < 3140);
  assert.ok(report.averageRangeBps !== null && report.averageRangeBps > 450);
});

test("summariseCandles handles empty input", () => {
  const report = summariseCandles([]);
  assert.equal(report.count, 0);
  assert.equal(report.open, null);
  assert.equal(report.vwap, null);
  assert.equal(report.totalVolume, 0);
});

test("rankHyperliquidFundingExtremes ranks positive, negative, and open interest", () => {
  const snapshots = [
    {
      coin: "BTC",
      midPrice: 100_000,
      markPrice: 100_000,
      oraclePrice: 99_990,
      fundingRate1h: 0.0000125,
      fundingRateAnnualisedPct: 10.95,
      openInterest: 50_000,
      dayNotionalVolumeUsd: 2_000_000_000,
    },
    {
      coin: "ETH",
      midPrice: 3_500,
      markPrice: 3_500,
      oraclePrice: 3_502,
      fundingRate1h: -0.00001,
      fundingRateAnnualisedPct: -8.76,
      openInterest: 120_000,
      dayNotionalVolumeUsd: 1_200_000_000,
    },
    {
      coin: "SOL",
      midPrice: 200,
      markPrice: 200,
      oraclePrice: 199.5,
      fundingRate1h: 0.00004,
      fundingRateAnnualisedPct: 35.04,
      openInterest: 80_000,
      dayNotionalVolumeUsd: 800_000_000,
    },
  ];

  const report = rankHyperliquidFundingExtremes(snapshots, 2);
  assert.equal(report.count, 3);
  assert.equal(report.highestPositive[0].coin, "SOL");
  assert.equal(report.mostNegative[0].coin, "ETH");
  assert.equal(report.highestOpenInterest[0].coin, "ETH");
  assert.equal(report.medianAnnualisedPct, 10.95);
  assert.equal(report.totalDayNotionalVolumeUsd, 4_000_000_000);
});

test("Hono app root, health, exchanges, and analytics route validation (zero network)", async () => {
  const app = createCryptoMarketApp({ testnet: false, enableLogger: false });

  const rootRes = await app.request("/");
  assert.equal(rootRes.status, 200);
  const rootJson = await rootRes.json();
  assert.equal(rootJson.version, "0.2.0");
  assert.equal(rootJson.exchanges.length, 10);
  assert.ok(rootJson.routes.some((r) => r.includes("/api/analytics/orderbook")));

  const healthRes = await app.request("/api/health");
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.count, 10);

  const badOb = await app.request("/api/analytics/orderbook?exchange=invalid&base=BTC");
  assert.equal(badOb.status, 400);

  const badLevels = await app.request("/api/analytics/orderbook?exchange=hyperliquid&levels=0");
  assert.equal(badLevels.status, 400);

  const badSpread = await app.request("/api/analytics/spread?base=BTC&exchanges=hyperliquid,nope");
  assert.equal(badSpread.status, 400);

  const badCandles = await app.request("/api/analytics/candles?exchange=hyperliquid&interval=2h");
  assert.equal(badCandles.status, 400);

  const badTopN = await app.request("/api/analytics/hyperliquid/funding?topN=-1");
  assert.equal(badTopN.status, 400);

  const notFound = await app.request("/api/unknown-route");
  assert.equal(notFound.status, 404);
  const notFoundJson = await notFound.json();
  assert.equal(notFoundJson.ok, false);
});
