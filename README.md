# hono-crypto-market-api

Typed [Hono v4](https://hono.dev/) REST and Server-Sent Events (SSE) crypto market data gateway for Node.js, covering 10 exchanges with live Hyperliquid WebSocket streaming and an end-to-end typed Hono RPC client (`hc<CryptoMarketApp>`).

No API keys are required for market data. Every exchange request goes through its typed TypeScript SDK from [Siebly](https://siebly.io) ([siebly.com](https://siebly.com)) with zero hand-rolled exchange REST clients or hardcoded exchange URLs.

## Features

- **End-to-end typed Hono RPC**: chained Hono route definitions exported as `CryptoMarketApp`, paired with `createMarketApiClient(baseUrl)` via `hono/client`.
- **Live Hyperliquid WebSocket over SSE**: `GET /api/hyperliquid/stream?coin=BTC` bridges `@siebly/hyperliquid-api`'s `WebsocketClient` (`l2Book` and `activeAssetCtx`) into Hono's `streamSSE`, with clean disconnect and unsubscribe handling.
- **10-exchange aggregation**: query normalised tickers, L2 order books, and OHLCV candles across Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX.
- **Hyperliquid perpetuals funding & OI**: `GET /api/hyperliquid/funding` returns live mark, oracle, and mid prices, 1h and annualised funding rates, open interest, and 24h notional volume.
- **Library or standalone CLI**: mount `createCryptoMarketApp()` in an existing Hono server or run it directly with `@hono/node-server`.

## Quick start

Requires Node.js 20+.

```bash
git clone https://github.com/harbourlark/hono-crypto-market-api.git
cd hono-crypto-market-api
npm install
npm run build
npm start
```

By default the server binds to `http://127.0.0.1:3088`. Pass `--port`, `--host`, or `--testnet` (for Hyperliquid testnet) as CLI flags:

```bash
node dist/server.js --port 4000
node dist/server.js --testnet
```

Run the live mainnet smoke test (verifies all 10 exchanges and live Hyperliquid SSE frames on an ephemeral port):

```bash
npm run smoke
```

## HTTP & SSE endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service status and the 10 supported exchanges |
| `GET` | `/api/exchanges` | Exchange metadata, market format, SDK name, and capabilities |
| `GET` | `/api/ticker?exchange=hyperliquid&base=BTC` | Single-exchange top-of-book ticker and spread (bps) |
| `GET` | `/api/tickers?base=BTC&exchanges=all` | Cross-exchange ticker summary across all 10 venues with best bid/ask venues |
| `GET` | `/api/orderbook?exchange=hyperliquid&base=ETH&depth=20` | Normalised L2 order book with mid price and spread (bps) |
| `GET` | `/api/candles?exchange=hyperliquid&base=BTC&interval=1h&limit=24` | Normalised OHLCV candles (`1m`, `5m`, `15m`, `1h`, `4h`, `1d`) |
| `GET` | `/api/hyperliquid/funding?coins=BTC,ETH,SOL` | Hyperliquid perp funding rates, mark/oracle prices, OI, and 24h volume |
| `GET` | `/api/hyperliquid/stream?coin=BTC` | Live Server-Sent Events stream of Hyperliquid `l2Book` and `activeAssetCtx` updates |

## Typed Hono RPC client usage

```ts
import { createMarketApiClient } from "hono-crypto-market-api/client";

const client = createMarketApiClient("http://127.0.0.1:3088");

const res = await client.api.tickers.$get({
  query: { base: "BTC", exchanges: "all" },
});
const summary = await res.json();
if (!("error" in summary)) {
  console.log(`${summary.succeeded}/10 venues, best bid: ${summary.bestBidVenue?.exchange}`);
}
```

## Mounting inside an existing Hono app

```ts
import { Hono } from "hono";
import { createCryptoMarketApp } from "hono-crypto-market-api";

const root = new Hono();
root.route("/market", createCryptoMarketApp({ testnet: false }));
```

## Supported exchanges and SDKs

All 10 active [Siebly](https://siebly.io) TypeScript exchange SDKs are wired in (full docs at [docs.siebly.com](https://docs.siebly.com/), Hyperliquid docs at [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/)):

| Exchange | Market format | SDK package | GitHub |
| --- | --- | --- | --- |
| Hyperliquid | `BTC-PERP` | `@siebly/hyperliquid-api` | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| Binance | `BTCUSDT` | `binance` | [sieblyio/binance](https://github.com/sieblyio/binance) |
| Bybit | `BTCUSDT` | `bybit-api` | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) |
| OKX | `BTC-USDT` | `okx-api` | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) |
| Bitget | `BTCUSDT` | `bitget-api` | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) |
| KuCoin | `BTC-USDT` | `kucoin-api` | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) |
| Gate.io | `BTC_USDT` | `gateio-api` | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) |
| Coinbase | `BTC-USD` | `coinbase-api` | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) |
| Kraken | `XBTUSD` | `@siebly/kraken-api` | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) |
| HTX | `btcusdt` | `@siebly/htx-api` | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) |

## Security note for authenticated extensions

This gateway serves public market data and does not require API keys. If you extend it with private account or order routes, always protect centralised exchange API keys with strict IP whitelists and grant only the minimum permissions needed for the required capabilities. On Hyperliquid, use a dedicated API wallet (agent key) rather than a main wallet private key.

## Licence

MIT
