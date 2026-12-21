import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import {
  WebsocketClient,
  type DefaultLogger,
  type WebsocketMessageEvent,
} from "@siebly/hyperliquid-api";
import {
  EXCHANGE_METADATA,
  fetchExchangeOrderBook,
  fetchExchangeTicker,
  fetchHyperliquidFunding,
  fetchMultiExchangeTickers,
  tryNormaliseBaseAsset,
} from "./orderbook.js";
import { fetchExchangeCandles } from "./candles.js";
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCandles,
  summariseCrossExchangeSpread,
} from "./analytics.js";
import {
  ALL_EXCHANGES,
  CANDLE_INTERVALS,
  isCandleInterval,
  isExchangeId,
  type ExchangeId,
  type MarketApiOptions,
} from "./types.js";

const VALID_QUOTE = /^[A-Z0-9]{2,12}$/;

const silentWsLogger: DefaultLogger = {
  trace: () => {},
  info: () => {},
  error: (...params: unknown[]) => {
    console.error(...params);
  },
};

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function parseBaseQuery(raw: string | undefined, paramName: string): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined) {
    return { ok: true, value: "BTC" };
  }
  const normalised = tryNormaliseBaseAsset(raw);
  if (!normalised) {
    return {
      ok: false,
      error: `Query parameter '${paramName}' must be an alphanumeric asset symbol (for example BTC, ETH, SOL).`,
    };
  }
  return { ok: true, value: normalised };
}

const positiveIntSchema = z.coerce.number().int().positive();

export function createCryptoMarketApp(options: MarketApiOptions = {}) {
  const testnet = options.testnet ?? false;
  const base = new Hono();

  base.use("*", cors());
  if (options.enableLogger) {
    base.use("*", logger());
  }

  base.notFound((c) => {
    return c.json({ ok: false, error: `Route not found: ${c.req.method} ${c.req.path}` }, 404);
  });

  base.onError((err, c) => {
    return c.json({ ok: false, error: formatError(err) }, 500);
  });

  const app = base
    .get("/", (c) => {
      return c.json({
        name: "hono-crypto-market-api",
        version: "0.2.0",
        exchanges: ALL_EXCHANGES,
        testnet,
        routes: [
          "GET /api/health",
          "GET /api/exchanges",
          "GET /api/ticker?exchange=hyperliquid&base=BTC",
          "GET /api/tickers?base=BTC&exchanges=all",
          "GET /api/orderbook?exchange=hyperliquid&base=BTC&depth=20",
          "GET /api/candles?exchange=hyperliquid&base=BTC&interval=1h&limit=24",
          "GET /api/hyperliquid/funding?coins=BTC,ETH,SOL",
          "GET /api/hyperliquid/stream?coin=BTC",
          "GET /api/analytics/orderbook?exchange=hyperliquid&base=BTC&depth=20&levels=10",
          "GET /api/analytics/spread?base=BTC&exchanges=all",
          "GET /api/analytics/candles?exchange=hyperliquid&base=BTC&interval=1h&limit=24",
          "GET /api/analytics/hyperliquid/funding?coins=BTC,ETH,SOL&limit=25&topN=5",
        ],
      });
    })
    .get("/api/health", (c) => {
      return c.json({
        ok: true,
        testnet,
        count: ALL_EXCHANGES.length,
        exchanges: ALL_EXCHANGES,
      });
    })
    .get("/api/exchanges", (c) => {
      return c.json({
        count: EXCHANGE_METADATA.length,
        exchanges: EXCHANGE_METADATA,
      });
    })
    .get("/api/ticker", async (c) => {
      const rawExchange = (c.req.query("exchange") ?? "hyperliquid").trim().toLowerCase();
      if (!isExchangeId(rawExchange)) {
        return c.json(
          { error: `Unsupported exchange "${rawExchange}". Allowed: ${ALL_EXCHANGES.join(", ")}` },
          400,
        );
      }
      const rawBase = c.req.query("base") ?? c.req.query("symbol");
      const baseParsed = parseBaseQuery(rawBase, c.req.query("base") !== undefined ? "base" : "symbol");
      if (!baseParsed.ok) {
        return c.json({ error: baseParsed.error }, 400);
      }
      const ticker = await fetchExchangeTicker(rawExchange, baseParsed.value, testnet);
      return c.json(ticker);
    })
    .get("/api/tickers", async (c) => {
      const rawBase = c.req.query("base") ?? c.req.query("symbol");
      const baseParsed = parseBaseQuery(rawBase, c.req.query("base") !== undefined ? "base" : "symbol");
      if (!baseParsed.ok) {
        return c.json({ error: baseParsed.error }, 400);
      }

      const rawList = c.req.query("exchanges");
      let exchanges: ExchangeId[] = [...ALL_EXCHANGES];

      if (rawList !== undefined && rawList.trim().toLowerCase() !== "all") {
        const parts = rawList
          .split(",")
          .map((item) => item.trim().toLowerCase())
          .filter(Boolean);
        if (parts.length === 0) {
          return c.json(
            { error: `No valid exchanges provided. Allowed: ${ALL_EXCHANGES.join(", ")}` },
            400,
          );
        }
        const invalid = parts.filter((item) => !isExchangeId(item));
        if (invalid.length > 0) {
          return c.json(
            {
              error: `Unsupported exchange(s): ${invalid.join(", ")}. Allowed: ${ALL_EXCHANGES.join(", ")}`,
            },
            400,
          );
        }
        exchanges = Array.from(new Set(parts as ExchangeId[]));
      }

      const summary = await fetchMultiExchangeTickers(baseParsed.value, exchanges, testnet);
      return c.json(summary);
    })
    .get("/api/orderbook", async (c) => {
      const rawExchange = (c.req.query("exchange") ?? "hyperliquid").trim().toLowerCase();
      if (!isExchangeId(rawExchange)) {
        return c.json(
          { error: `Unsupported exchange "${rawExchange}". Allowed: ${ALL_EXCHANGES.join(", ")}` },
          400,
        );
      }
      const rawBase = c.req.query("base") ?? c.req.query("symbol");
      const baseParsed = parseBaseQuery(rawBase, c.req.query("base") !== undefined ? "base" : "symbol");
      if (!baseParsed.ok) {
        return c.json({ error: baseParsed.error }, 400);
      }
      const depthParsed = positiveIntSchema.safeParse(c.req.query("depth") ?? 20);
      if (!depthParsed.success) {
        return c.json({ error: "Query parameter 'depth' must be a positive integer." }, 400);
      }
      const book = await fetchExchangeOrderBook(
        rawExchange,
        baseParsed.value,
        Math.min(depthParsed.data, 100),
        testnet,
      );
      return c.json(book);
    })
    .get("/api/candles", async (c) => {
      const rawExchange = (c.req.query("exchange") ?? "hyperliquid").trim().toLowerCase();
      if (!isExchangeId(rawExchange)) {
        return c.json(
          { error: `Unsupported exchange "${rawExchange}". Allowed: ${ALL_EXCHANGES.join(", ")}` },
          400,
        );
      }
      const rawInterval = c.req.query("interval") ?? "1h";
      if (!isCandleInterval(rawInterval)) {
        return c.json(
          {
            error: `Unsupported interval "${rawInterval}". Allowed: ${CANDLE_INTERVALS.join(", ")}`,
          },
          400,
        );
      }
      const limitParsed = positiveIntSchema.safeParse(c.req.query("limit") ?? 24);
      if (!limitParsed.success) {
        return c.json({ error: "Query parameter 'limit' must be a positive integer." }, 400);
      }
      const rawBase = c.req.query("base") ?? c.req.query("symbol");
      const baseParsed = parseBaseQuery(rawBase, c.req.query("base") !== undefined ? "base" : "symbol");
      if (!baseParsed.ok) {
        return c.json({ error: baseParsed.error }, 400);
      }
      const rawQuote = c.req.query("quote");
      const quote = (rawQuote ?? "USDT").trim().toUpperCase();
      if (!VALID_QUOTE.test(quote)) {
        return c.json(
          { error: "Query parameter 'quote' must be an alphanumeric quote currency (for example USDT or USD)." },
          400,
        );
      }
      const candles = await fetchExchangeCandles({
        exchange: rawExchange,
        symbol: baseParsed.value,
        quote,
        interval: rawInterval,
        limit: Math.min(limitParsed.data, 500),
        testnet,
      });
      return c.json({
        exchange: rawExchange,
        symbol: baseParsed.value,
        interval: rawInterval,
        count: candles.length,
        candles,
      });
    })
    .get("/api/hyperliquid/funding", async (c) => {
      const rawCoins = c.req.query("coins");
      let coins: string[] | undefined;
      if (rawCoins !== undefined) {
        const parts = rawCoins
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (parts.length === 0) {
          return c.json(
            { error: "Query parameter 'coins' must list at least one valid coin symbol." },
            400,
          );
        }
        const normalised: string[] = [];
        for (const item of parts) {
          const parsed = tryNormaliseBaseAsset(item);
          if (!parsed) {
            return c.json({ error: `Invalid coin symbol "${item}" in query parameter 'coins'.` }, 400);
          }
          normalised.push(parsed);
        }
        coins = Array.from(new Set(normalised));
      }
      const limitParsed = positiveIntSchema.safeParse(c.req.query("limit") ?? 15);
      if (!limitParsed.success) {
        return c.json({ error: "Query parameter 'limit' must be a positive integer." }, 400);
      }
      const snapshots = await fetchHyperliquidFunding(
        coins,
        Math.min(limitParsed.data, 100),
        testnet,
      );
      return c.json({
        exchange: "hyperliquid",
        testnet,
        count: snapshots.length,
        snapshots,
      });
    })
    .get("/api/analytics/orderbook", async (c) => {
      const rawExchange = (c.req.query("exchange") ?? "hyperliquid").trim().toLowerCase();
      if (!isExchangeId(rawExchange)) {
        return c.json(
          { error: `Unsupported exchange "${rawExchange}". Allowed: ${ALL_EXCHANGES.join(", ")}` },
          400,
        );
      }
      const rawBase = c.req.query("base") ?? c.req.query("symbol");
      const baseParsed = parseBaseQuery(rawBase, c.req.query("base") !== undefined ? "base" : "symbol");
      if (!baseParsed.ok) {
        return c.json({ error: baseParsed.error }, 400);
      }
      const depthParsed = positiveIntSchema.safeParse(c.req.query("depth") ?? 20);
      if (!depthParsed.success) {
        return c.json({ error: "Query parameter 'depth' must be a positive integer." }, 400);
      }
      const levelsParsed = positiveIntSchema.safeParse(c.req.query("levels") ?? 10);
      if (!levelsParsed.success) {
        return c.json({ error: "Query parameter 'levels' must be a positive integer." }, 400);
      }
      const depth = Math.min(depthParsed.data, 100);
      const book = await fetchExchangeOrderBook(rawExchange, baseParsed.value, depth, testnet);
      const analytics = computeOrderBookImbalance(book, Math.min(levelsParsed.data, depth));
      return c.json(analytics);
    })
    .get("/api/analytics/spread", async (c) => {
      const rawBase = c.req.query("base") ?? c.req.query("symbol");
      const baseParsed = parseBaseQuery(rawBase, c.req.query("base") !== undefined ? "base" : "symbol");
      if (!baseParsed.ok) {
        return c.json({ error: baseParsed.error }, 400);
      }
      const rawList = c.req.query("exchanges");
      let exchanges: ExchangeId[] = [...ALL_EXCHANGES];
      if (rawList !== undefined && rawList.trim().toLowerCase() !== "all") {
        const parts = rawList
          .split(",")
          .map((item) => item.trim().toLowerCase())
          .filter(Boolean);
        if (parts.length === 0) {
          return c.json(
            { error: `No valid exchanges provided. Allowed: ${ALL_EXCHANGES.join(", ")}` },
            400,
          );
        }
        const invalid = parts.filter((item) => !isExchangeId(item));
        if (invalid.length > 0) {
          return c.json(
            {
              error: `Unsupported exchange(s): ${invalid.join(", ")}. Allowed: ${ALL_EXCHANGES.join(", ")}`,
            },
            400,
          );
        }
        exchanges = Array.from(new Set(parts as ExchangeId[]));
      }
      const summary = await fetchMultiExchangeTickers(baseParsed.value, exchanges, testnet);
      return c.json(summariseCrossExchangeSpread(summary));
    })
    .get("/api/analytics/candles", async (c) => {
      const rawExchange = (c.req.query("exchange") ?? "hyperliquid").trim().toLowerCase();
      if (!isExchangeId(rawExchange)) {
        return c.json(
          { error: `Unsupported exchange "${rawExchange}". Allowed: ${ALL_EXCHANGES.join(", ")}` },
          400,
        );
      }
      const rawInterval = c.req.query("interval") ?? "1h";
      if (!isCandleInterval(rawInterval)) {
        return c.json(
          {
            error: `Unsupported interval "${rawInterval}". Allowed: ${CANDLE_INTERVALS.join(", ")}`,
          },
          400,
        );
      }
      const limitParsed = positiveIntSchema.safeParse(c.req.query("limit") ?? 24);
      if (!limitParsed.success) {
        return c.json({ error: "Query parameter 'limit' must be a positive integer." }, 400);
      }
      const rawBase = c.req.query("base") ?? c.req.query("symbol");
      const baseParsed = parseBaseQuery(rawBase, c.req.query("base") !== undefined ? "base" : "symbol");
      if (!baseParsed.ok) {
        return c.json({ error: baseParsed.error }, 400);
      }
      const rawQuote = c.req.query("quote");
      const quote = (rawQuote ?? "USDT").trim().toUpperCase();
      if (!VALID_QUOTE.test(quote)) {
        return c.json(
          { error: "Query parameter 'quote' must be an alphanumeric quote currency (for example USDT or USD)." },
          400,
        );
      }
      const candles = await fetchExchangeCandles({
        exchange: rawExchange,
        symbol: baseParsed.value,
        quote,
        interval: rawInterval,
        limit: Math.min(limitParsed.data, 500),
        testnet,
      });
      return c.json(summariseCandles(candles));
    })
    .get("/api/analytics/hyperliquid/funding", async (c) => {
      const rawCoins = c.req.query("coins");
      let coins: string[] | undefined;
      if (rawCoins !== undefined) {
        const parts = rawCoins
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (parts.length === 0) {
          return c.json(
            { error: "Query parameter 'coins' must list at least one valid coin symbol." },
            400,
          );
        }
        const normalised: string[] = [];
        for (const item of parts) {
          const parsed = tryNormaliseBaseAsset(item);
          if (!parsed) {
            return c.json({ error: `Invalid coin symbol "${item}" in query parameter 'coins'.` }, 400);
          }
          normalised.push(parsed);
        }
        coins = Array.from(new Set(normalised));
      }
      const limitParsed = positiveIntSchema.safeParse(c.req.query("limit") ?? 25);
      if (!limitParsed.success) {
        return c.json({ error: "Query parameter 'limit' must be a positive integer." }, 400);
      }
      const topNParsed = positiveIntSchema.safeParse(c.req.query("topN") ?? 5);
      if (!topNParsed.success) {
        return c.json({ error: "Query parameter 'topN' must be a positive integer." }, 400);
      }
      const snapshots = await fetchHyperliquidFunding(
        coins,
        Math.min(limitParsed.data, 100),
        testnet,
      );
      return c.json({
        exchange: "hyperliquid",
        testnet,
        ...rankHyperliquidFundingExtremes(snapshots, Math.min(topNParsed.data, 50)),
      });
    })
    .get("/api/hyperliquid/stream", (c) => {
      const rawCoin = c.req.query("coin") ?? c.req.query("symbol");
      const coinParsed = parseBaseQuery(rawCoin, c.req.query("coin") !== undefined ? "coin" : "symbol");
      if (!coinParsed.ok) {
        return c.json({ error: coinParsed.error }, 400);
      }
      const coin = coinParsed.value;

      return streamSSE(c, async (stream) => {
        let closed = false;
        let eventId = 0;

        await stream.writeSSE({
          id: String(++eventId),
          event: "ready",
          data: JSON.stringify({ coin, testnet, timestampMs: Date.now() }),
        });

        const wsClient = new WebsocketClient(
          {
            testnet,
            connectionTimeout: 10_000,
            pongTimeout: 5_000,
          },
          silentWsLogger,
        );

        const closeOnce = () => {
          if (closed) return;
          closed = true;
          wsClient.closeAll();
        };

        const queueWrite = (event: string, payload: unknown) => {
          if (closed) return;
          void stream
            .writeSSE({
              id: String(++eventId),
              event,
              data: JSON.stringify(payload),
            })
            .catch(() => {
              closeOnce();
            });
        };

        wsClient.on("message", (msg: WebsocketMessageEvent) => {
          if (closed) return;
          if (msg.channel === "l2Book") {
            const [rawBids, rawAsks] = msg.data.levels;
            const bids = rawBids.slice(0, 10).map((l) => ({ price: Number(l.px), size: Number(l.sz) }));
            const asks = rawAsks.slice(0, 10).map((l) => ({ price: Number(l.px), size: Number(l.sz) }));
            const bestBid = bids[0]?.price ?? null;
            const bestAsk = asks[0]?.price ?? null;
            const midPrice = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null;
            queueWrite("l2Book", {
              coin: msg.data.coin,
              bestBid,
              bestAsk,
              midPrice,
              bids,
              asks,
              timestampMs: msg.data.time,
            });
          } else if (msg.channel === "activeAssetCtx") {
            const { ctx } = msg.data;
            queueWrite("activeAssetCtx", {
              coin: msg.data.coin,
              markPrice: Number(ctx.markPx),
              midPrice: ctx.midPx ? Number(ctx.midPx) : null,
              oraclePrice: Number(ctx.oraclePx),
              fundingRate1h: Number(ctx.funding),
              openInterest: Number(ctx.openInterest),
              dayNotionalVolumeUsd: Number(ctx.dayNtlVlm),
              timestampMs: Date.now(),
            });
          }
        });

        wsClient.on("exception", (err: unknown) => {
          queueWrite("error", { message: formatError(err) });
        });

        stream.onAbort(closeOnce);

        try {
          await wsClient.subscribe([
            { type: "l2Book", coin, fast: true },
            { type: "activeAssetCtx", coin },
          ]);

          while (!closed) {
            await stream.sleep(15_000);
            if (!closed) {
              await stream.writeSSE({
                id: String(++eventId),
                event: "ping",
                data: JSON.stringify({ timestampMs: Date.now() }),
              });
            }
          }
        } catch (err) {
          queueWrite("error", { message: formatError(err) });
        } finally {
          closeOnce();
        }
      });
    });

  return app;
}

export type CryptoMarketApp = ReturnType<typeof createCryptoMarketApp>;
