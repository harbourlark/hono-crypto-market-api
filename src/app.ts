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
  normaliseBaseAsset,
} from "./orderbook.js";
import { fetchExchangeCandles } from "./candles.js";
import {
  ALL_EXCHANGES,
  CANDLE_INTERVALS,
  isCandleInterval,
  isExchangeId,
  type ExchangeId,
  type MarketApiOptions,
} from "./types.js";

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

const positiveIntSchema = z.coerce.number().int().positive();

export function createCryptoMarketApp(options: MarketApiOptions = {}) {
  const testnet = options.testnet ?? false;
  const base = new Hono();

  base.use("*", cors());
  if (options.enableLogger) {
    base.use("*", logger());
  }

  base.onError((err, c) => {
    return c.json({ ok: false, error: formatError(err) }, 500);
  });

  const app = base
    .get("/", (c) => {
      return c.json({
        name: "hono-crypto-market-api",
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
      const rawExchange = (c.req.query("exchange") ?? "hyperliquid").toLowerCase();
      if (!isExchangeId(rawExchange)) {
        return c.json(
          { error: `Unsupported exchange "${rawExchange}". Allowed: ${ALL_EXCHANGES.join(", ")}` },
          400,
        );
      }
      const symbol = normaliseBaseAsset(c.req.query("base") ?? c.req.query("symbol"));
      const ticker = await fetchExchangeTicker(rawExchange, symbol, testnet);
      return c.json(ticker);
    })
    .get("/api/tickers", async (c) => {
      const symbol = normaliseBaseAsset(c.req.query("base") ?? c.req.query("symbol"));
      const rawList = c.req.query("exchanges");
      let exchanges: ExchangeId[] = [...ALL_EXCHANGES];

      if (rawList && rawList.trim().toLowerCase() !== "all") {
        const picked = rawList
          .split(",")
          .map((item) => item.trim().toLowerCase())
          .filter(isExchangeId);
        if (picked.length === 0) {
          return c.json(
            { error: `No valid exchanges provided. Allowed: ${ALL_EXCHANGES.join(", ")}` },
            400,
          );
        }
        exchanges = picked;
      }

      const summary = await fetchMultiExchangeTickers(symbol, exchanges, testnet);
      return c.json(summary);
    })
    .get("/api/orderbook", async (c) => {
      const rawExchange = (c.req.query("exchange") ?? "hyperliquid").toLowerCase();
      if (!isExchangeId(rawExchange)) {
        return c.json(
          { error: `Unsupported exchange "${rawExchange}". Allowed: ${ALL_EXCHANGES.join(", ")}` },
          400,
        );
      }
      const symbol = normaliseBaseAsset(c.req.query("base") ?? c.req.query("symbol"));
      const depthParsed = positiveIntSchema.safeParse(c.req.query("depth") ?? 20);
      if (!depthParsed.success) {
        return c.json({ error: "Query parameter 'depth' must be a positive integer." }, 400);
      }
      const book = await fetchExchangeOrderBook(
        rawExchange,
        symbol,
        Math.min(depthParsed.data, 100),
        testnet,
      );
      return c.json(book);
    })
    .get("/api/candles", async (c) => {
      const rawExchange = (c.req.query("exchange") ?? "hyperliquid").toLowerCase();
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
      const symbol = normaliseBaseAsset(c.req.query("base") ?? c.req.query("symbol"));
      const quote = (c.req.query("quote") ?? "USDT").trim().toUpperCase();
      const candles = await fetchExchangeCandles({
        exchange: rawExchange,
        symbol,
        quote,
        interval: rawInterval,
        limit: Math.min(limitParsed.data, 500),
        testnet,
      });
      return c.json({
        exchange: rawExchange,
        symbol,
        interval: rawInterval,
        count: candles.length,
        candles,
      });
    })
    .get("/api/hyperliquid/funding", async (c) => {
      const rawCoins = c.req.query("coins");
      const coins = rawCoins
        ? rawCoins
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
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
    .get("/api/hyperliquid/stream", (c) => {
      const coin = normaliseBaseAsset(c.req.query("coin") ?? c.req.query("symbol"));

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

        const queueWrite = (event: string, payload: unknown) => {
          if (closed) return;
          void stream
            .writeSSE({
              id: String(++eventId),
              event,
              data: JSON.stringify(payload),
            })
            .catch(() => {
              closed = true;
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

        stream.onAbort(() => {
          closed = true;
          wsClient.closeAll();
        });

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
          closed = true;
          wsClient.closeAll();
        }
      });
    });

  return app;
}

export type CryptoMarketApp = ReturnType<typeof createCryptoMarketApp>;
