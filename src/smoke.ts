import assert from "node:assert/strict";
import { createMarketApiClient } from "./client.js";
import { startServer } from "./server.js";

async function readHyperliquidSse(baseUrl: string): Promise<{ gotBook: boolean; gotCtx: boolean }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let gotBook = false;
  let gotCtx = false;

  try {
    const res = await fetch(`${baseUrl}/api/hyperliquid/stream?coin=BTC`, {
      signal: controller.signal,
    });
    assert.equal(res.status, 200, "SSE endpoint should return HTTP 200");
    assert.ok(res.body, "SSE response should have a readable body");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (!gotBook || !gotCtx) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        if (block.includes("event: l2Book")) gotBook = true;
        if (block.includes("event: activeAssetCtx")) gotCtx = true;
      }
    }

    controller.abort();
    await reader.cancel().catch(() => {});
  } catch (err) {
    if (!(err instanceof Error && err.name === "AbortError")) {
      throw err;
    }
  } finally {
    clearTimeout(timeout);
  }

  return { gotBook, gotCtx };
}

async function runSmoke(): Promise<void> {
  const running = await startServer({ port: 0, host: "127.0.0.1", testnet: false, enableLogger: false });
  const client = createMarketApiClient(running.baseUrl);

  try {
    console.log(`[smoke] Server started at ${running.baseUrl}`);

    const healthRes = await client.api.health.$get();
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.count, 10);
    console.log(`[smoke] /api/health OK (${health.count} exchanges)`);

    const tickersRes = await client.api.tickers.$get({ query: { base: "BTC", exchanges: "all" } });
    assert.equal(tickersRes.status, 200);
    const tickers = await tickersRes.json();
    if ("error" in tickers) {
      throw new Error(`Unexpected /api/tickers error: ${tickers.error}`);
    }
    console.log(
      `[smoke] /api/tickers BTC: ${tickers.succeeded}/${tickers.requested} exchanges succeeded`,
    );
    if (tickers.errors.length > 0) {
      console.log("[smoke] Ticker errors:", tickers.errors);
    }
    assert.equal(tickers.succeeded, 10, "Expected all 10 exchanges to return BTC tickers");

    const obRes = await client.api.orderbook.$get({
      query: { exchange: "hyperliquid", base: "ETH", depth: "5" },
    });
    assert.equal(obRes.status, 200);
    const ob = await obRes.json();
    if ("error" in ob) {
      throw new Error(`Unexpected /api/orderbook error: ${ob.error}`);
    }
    assert.ok(ob.bids.length > 0 && ob.asks.length > 0);
    console.log(
      `[smoke] /api/orderbook hyperliquid ETH: mid=${ob.midPrice.toFixed(2)}, spread=${ob.spreadBps} bps`,
    );

    const candlesRes = await client.api.candles.$get({
      query: { exchange: "hyperliquid", base: "BTC", interval: "1h", limit: "10" },
    });
    assert.equal(candlesRes.status, 200);
    const candles = await candlesRes.json();
    if ("error" in candles) {
      throw new Error(`Unexpected /api/candles error: ${candles.error}`);
    }
    assert.ok(candles.count >= 5);
    console.log(
      `[smoke] /api/candles hyperliquid BTC 1h: ${candles.count} bars (latest close=${candles.candles[candles.candles.length - 1]?.close})`,
    );

    const fundingRes = await client.api.hyperliquid.funding.$get({
      query: { coins: "BTC,ETH,SOL" },
    });
    assert.equal(fundingRes.status, 200);
    const funding = await fundingRes.json();
    if ("error" in funding) {
      throw new Error(`Unexpected /api/hyperliquid/funding error: ${funding.error}`);
    }
    assert.equal(funding.count, 3);
    console.log(
      `[smoke] /api/hyperliquid/funding: ${funding.snapshots.map((s) => `${s.coin}=${s.fundingRateAnnualisedPct}%/yr`).join(", ")}`,
    );

    const sse = await readHyperliquidSse(running.baseUrl);
    assert.equal(sse.gotBook, true, "Expected live Hyperliquid l2Book SSE frame");
    assert.equal(sse.gotCtx, true, "Expected live Hyperliquid activeAssetCtx SSE frame");
    console.log("[smoke] /api/hyperliquid/stream SSE OK (received l2Book + activeAssetCtx)");

    console.log("[smoke] ALL CHECKS PASSED");
  } finally {
    await running.close();
  }
}

runSmoke()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[smoke] FAILED:", err);
    process.exit(1);
  });
