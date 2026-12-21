import { getPublicClient } from "./clients.js";
import {
  ALL_EXCHANGES,
  type BookLevel,
  type ExchangeFailure,
  type ExchangeId,
  type ExchangeMetadata,
  type ExchangeTicker,
  type HyperliquidFundingSnapshot,
  type MultiTickerSummary,
  type NormalizedOrderBook,
} from "./types.js";

const VALID_BASE_ASSET = /^[A-Z0-9]{1,16}$/;

export const EXCHANGE_METADATA: readonly ExchangeMetadata[] = [
  {
    id: "hyperliquid",
    name: "Hyperliquid",
    marketFormat: "BTC-PERP",
    sdk: "@siebly/hyperliquid-api",
    capabilities: ["ticker", "orderbook", "candles", "funding", "sse_stream"],
  },
  {
    id: "binance",
    name: "Binance",
    marketFormat: "BTCUSDT",
    sdk: "binance",
    capabilities: ["ticker", "orderbook", "candles"],
  },
  {
    id: "bybit",
    name: "Bybit",
    marketFormat: "BTCUSDT",
    sdk: "bybit-api",
    capabilities: ["ticker", "orderbook", "candles"],
  },
  {
    id: "okx",
    name: "OKX",
    marketFormat: "BTC-USDT",
    sdk: "okx-api",
    capabilities: ["ticker", "orderbook", "candles"],
  },
  {
    id: "bitget",
    name: "Bitget",
    marketFormat: "BTCUSDT",
    sdk: "bitget-api",
    capabilities: ["ticker", "orderbook", "candles"],
  },
  {
    id: "kucoin",
    name: "KuCoin",
    marketFormat: "BTC-USDT",
    sdk: "kucoin-api",
    capabilities: ["ticker", "orderbook", "candles"],
  },
  {
    id: "gateio",
    name: "Gate.io",
    marketFormat: "BTC_USDT",
    sdk: "gateio-api",
    capabilities: ["ticker", "orderbook", "candles"],
  },
  {
    id: "coinbase",
    name: "Coinbase",
    marketFormat: "BTC-USD",
    sdk: "coinbase-api",
    capabilities: ["ticker", "orderbook", "candles"],
  },
  {
    id: "kraken",
    name: "Kraken",
    marketFormat: "XBTUSD",
    sdk: "@siebly/kraken-api",
    capabilities: ["ticker", "orderbook", "candles"],
  },
  {
    id: "htx",
    name: "HTX",
    marketFormat: "btcusdt",
    sdk: "@siebly/htx-api",
    capabilities: ["ticker", "orderbook", "candles"],
  },
];

function parseTupleLevels(
  rows: ReadonlyArray<ReadonlyArray<string | number>>,
  limit: number,
): BookLevel[] {
  const levels: BookLevel[] = [];
  for (const row of rows) {
    if (levels.length >= limit) break;
    const price = Number(row[0]);
    const size = Number(row[1]);
    if (Number.isFinite(price) && Number.isFinite(size) && price > 0 && size > 0) {
      levels.push({ price, size });
    }
  }
  return levels;
}

/**
 * Strips common quote suffixes (USDT, USDC, USD, PERP) and returns an uppercase
 * alphanumeric base asset, or null if the input is blank or contains invalid characters.
 */
export function tryNormaliseBaseAsset(raw: string | undefined | null): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim().toUpperCase();
  if (trimmed.length === 0) return null;
  const stripped = trimmed.replace(/[-/_]?(USDT|USDC|USD|PERP)$/, "");
  if (!VALID_BASE_ASSET.test(stripped)) return null;
  return stripped;
}

export function normaliseBaseAsset(raw: string | undefined | null): string {
  return tryNormaliseBaseAsset(raw) ?? "BTC";
}

function buildOrderBook(
  exchange: ExchangeId,
  market: string,
  symbol: string,
  bids: BookLevel[],
  asks: BookLevel[],
  latencyMs: number,
): NormalizedOrderBook {
  const bestBid = bids[0]?.price;
  const bestAsk = asks[0]?.price;
  if (bestBid === undefined || bestAsk === undefined) {
    throw new Error(`Empty order book for ${market} on ${exchange}`);
  }
  const midPrice = (bestBid + bestAsk) / 2;
  const spreadBps = Math.round(((bestAsk - bestBid) / midPrice) * 10_000 * 100) / 100;
  return {
    exchange,
    market,
    symbol,
    bids,
    asks,
    bestBid,
    bestAsk,
    midPrice,
    spreadBps,
    latencyMs,
    timestampMs: Date.now(),
  };
}

export function bookToTicker(book: NormalizedOrderBook): ExchangeTicker {
  return {
    exchange: book.exchange,
    market: book.market,
    symbol: book.symbol,
    bestBid: book.bestBid,
    bestAsk: book.bestAsk,
    midPrice: book.midPrice,
    spreadBps: book.spreadBps,
    latencyMs: book.latencyMs,
    timestampMs: book.timestampMs,
  };
}

export async function fetchExchangeOrderBook(
  exchange: ExchangeId,
  rawSymbol: string,
  depth = 20,
  testnet = false,
): Promise<NormalizedOrderBook> {
  const base = normaliseBaseAsset(rawSymbol);
  const clampedDepth = Math.max(1, Math.min(Math.trunc(depth), 100));
  const started = performance.now();

  switch (exchange) {
    case "hyperliquid": {
      const client = getPublicClient("hyperliquid", testnet);
      const book = await client.getOrderBook({ coin: base });
      if (!book || !book.levels) {
        throw new Error(`No order book returned for ${base} on Hyperliquid`);
      }
      const [rawBids, rawAsks] = book.levels;
      return buildOrderBook(
        exchange,
        `${base}-PERP`,
        base,
        rawBids.slice(0, clampedDepth).map((l) => ({ price: Number(l.px), size: Number(l.sz) })),
        rawAsks.slice(0, clampedDepth).map((l) => ({ price: Number(l.px), size: Number(l.sz) })),
        Math.round(performance.now() - started),
      );
    }

    case "binance": {
      const client = getPublicClient("binance");
      const market = `${base}USDT`;
      const book = await client.getOrderBook({
        symbol: market,
        limit: Math.min(clampedDepth, 500),
      });
      return buildOrderBook(
        exchange,
        market,
        base,
        parseTupleLevels(book.bids, clampedDepth),
        parseTupleLevels(book.asks, clampedDepth),
        Math.round(performance.now() - started),
      );
    }

    case "bybit": {
      const client = getPublicClient("bybit");
      const market = `${base}USDT`;
      const res = await client.getOrderbook({
        category: "spot",
        symbol: market,
        limit: Math.min(clampedDepth, 200),
      });
      return buildOrderBook(
        exchange,
        market,
        base,
        parseTupleLevels(res.result.b, clampedDepth),
        parseTupleLevels(res.result.a, clampedDepth),
        Math.round(performance.now() - started),
      );
    }

    case "okx": {
      const client = getPublicClient("okx");
      const market = `${base}-USDT`;
      const books = await client.getOrderBook({
        instId: market,
        sz: String(Math.min(clampedDepth, 400)),
      });
      const first = books[0];
      if (!first) {
        throw new Error(`No order book returned for ${market} on OKX`);
      }
      return buildOrderBook(
        exchange,
        market,
        base,
        parseTupleLevels(first.bids, clampedDepth),
        parseTupleLevels(first.asks, clampedDepth),
        Math.round(performance.now() - started),
      );
    }

    case "bitget": {
      const client = getPublicClient("bitget");
      const market = `${base}USDT`;
      const res = await client.getSpotOrderBookDepth({
        symbol: market,
        type: "step0",
        limit: String(Math.min(clampedDepth, 150)),
      });
      return buildOrderBook(
        exchange,
        market,
        base,
        parseTupleLevels(res.data.bids, clampedDepth),
        parseTupleLevels(res.data.asks, clampedDepth),
        Math.round(performance.now() - started),
      );
    }

    case "kucoin": {
      const client = getPublicClient("kucoin");
      const market = `${base}-USDT`;
      const res = await client.getOrderBookLevel100({ symbol: market });
      return buildOrderBook(
        exchange,
        market,
        base,
        parseTupleLevels(res.data.bids, clampedDepth),
        parseTupleLevels(res.data.asks, clampedDepth),
        Math.round(performance.now() - started),
      );
    }

    case "gateio": {
      const client = getPublicClient("gateio");
      const market = `${base}_USDT`;
      const book = await client.getSpotOrderBook({
        currency_pair: market,
        limit: Math.min(clampedDepth, 100),
      });
      return buildOrderBook(
        exchange,
        market,
        base,
        parseTupleLevels(book.bids, clampedDepth),
        parseTupleLevels(book.asks, clampedDepth),
        Math.round(performance.now() - started),
      );
    }

    case "coinbase": {
      const client = getPublicClient("coinbase");
      const market = `${base}-USD`;
      const res = await client.getPublicProductBook({
        product_id: market,
        limit: Math.min(clampedDepth, 200),
      });
      return buildOrderBook(
        exchange,
        market,
        base,
        res.pricebook.bids
          .slice(0, clampedDepth)
          .map((l) => ({ price: Number(l.price), size: Number(l.size) })),
        res.pricebook.asks
          .slice(0, clampedDepth)
          .map((l) => ({ price: Number(l.price), size: Number(l.size) })),
        Math.round(performance.now() - started),
      );
    }

    case "kraken": {
      const client = getPublicClient("kraken");
      const krakenBase = base === "BTC" ? "XBT" : base;
      const market = `${krakenBase}USD`;
      const res = await client.getOrderBook({
        pair: market,
        count: Math.min(clampedDepth, 500),
      });
      const pairKey = Object.keys(res.result)[0];
      if (!pairKey) {
        throw new Error(`No order book returned for ${market} on Kraken`);
      }
      const book = res.result[pairKey];
      return buildOrderBook(
        exchange,
        pairKey,
        base,
        parseTupleLevels(book.bids, clampedDepth),
        parseTupleLevels(book.asks, clampedDepth),
        Math.round(performance.now() - started),
      );
    }

    case "htx": {
      const client = getPublicClient("htx");
      const market = `${base.toLowerCase()}usdt`;
      const res = await client.getMarketDepth({
        symbol: market,
        type: "step0",
        depth: 20,
      });
      return buildOrderBook(
        exchange,
        market.toUpperCase(),
        base,
        parseTupleLevels(res.tick.bids, clampedDepth),
        parseTupleLevels(res.tick.asks, clampedDepth),
        Math.round(performance.now() - started),
      );
    }
  }
}

export async function fetchExchangeTicker(
  exchange: ExchangeId,
  rawSymbol: string,
  testnet = false,
): Promise<ExchangeTicker> {
  const book = await fetchExchangeOrderBook(exchange, rawSymbol, 5, testnet);
  return bookToTicker(book);
}

export async function fetchMultiExchangeTickers(
  rawSymbol: string,
  exchanges: readonly ExchangeId[] = ALL_EXCHANGES,
  testnet = false,
): Promise<MultiTickerSummary> {
  const symbol = normaliseBaseAsset(rawSymbol);
  const uniqueExchanges = Array.from(new Set(exchanges));
  const settled = await Promise.allSettled(
    uniqueExchanges.map((ex) => fetchExchangeTicker(ex, symbol, testnet)),
  );

  const tickers: ExchangeTicker[] = [];
  const errors: ExchangeFailure[] = [];

  for (let i = 0; i < settled.length; i += 1) {
    const entry = settled[i];
    const ex = uniqueExchanges[i];
    if (entry.status === "fulfilled") {
      tickers.push(entry.value);
    } else {
      const reason = entry.reason;
      errors.push({
        exchange: ex,
        message: reason instanceof Error ? reason.message : String(reason),
      });
    }
  }

  let bestBidVenue: { exchange: ExchangeId; price: number } | null = null;
  let bestAskVenue: { exchange: ExchangeId; price: number } | null = null;

  for (const t of tickers) {
    if (!bestBidVenue || t.bestBid > bestBidVenue.price) {
      bestBidVenue = { exchange: t.exchange, price: t.bestBid };
    }
    if (!bestAskVenue || t.bestAsk < bestAskVenue.price) {
      bestAskVenue = { exchange: t.exchange, price: t.bestAsk };
    }
  }

  const crossSpreadBps =
    bestBidVenue && bestAskVenue && bestAskVenue.price > 0
      ? Math.round(
          ((bestAskVenue.price - bestBidVenue.price) /
            ((bestAskVenue.price + bestBidVenue.price) / 2)) *
            10_000 *
            100,
        ) / 100
      : null;

  return {
    symbol,
    requested: uniqueExchanges.length,
    succeeded: tickers.length,
    failed: errors.length,
    bestBidVenue,
    bestAskVenue,
    crossSpreadBps,
    tickers,
    errors,
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchHyperliquidFunding(
  coins?: string[],
  limit = 15,
  testnet = false,
): Promise<HyperliquidFundingSnapshot[]> {
  const client = getPublicClient("hyperliquid", testnet);
  const [meta, contexts] = await client.getPerpAssetContexts();
  const wanted =
    coins && coins.length > 0
      ? new Set(coins.map((c) => normaliseBaseAsset(c)))
      : null;

  const rows: HyperliquidFundingSnapshot[] = [];
  for (let i = 0; i < meta.universe.length; i += 1) {
    const asset = meta.universe[i];
    const ctx = contexts[i];
    if (!asset || !ctx) continue;
    if (wanted && !wanted.has(asset.name.toUpperCase())) continue;

    const fundingRate1h = Number(ctx.funding);
    rows.push({
      coin: asset.name,
      midPrice: ctx.midPx ? Number(ctx.midPx) : null,
      markPrice: Number(ctx.markPx),
      oraclePrice: Number(ctx.oraclePx),
      fundingRate1h,
      fundingRateAnnualisedPct: Math.round(fundingRate1h * 24 * 365 * 100 * 100) / 100,
      openInterest: Number(ctx.openInterest),
      dayNotionalVolumeUsd: Number(ctx.dayNtlVlm),
    });
  }

  rows.sort((a, b) => b.dayNotionalVolumeUsd - a.dayNotionalVolumeUsd);
  return wanted ? rows : rows.slice(0, Math.max(1, Math.min(Math.trunc(limit), 100)));
}
