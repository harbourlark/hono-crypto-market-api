# hono-crypto-market-api

[![npm version](https://img.shields.io/npm/v/hono-crypto-market-api.svg)](https://www.npmjs.com/package/hono-crypto-market-api)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![Hono](https://img.shields.io/badge/Hono-v4-E36002.svg)](https://hono.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Typed [Hono v4](https://hono.dev/) REST and Server-Sent Events (SSE) crypto market data gateway for Node.js, covering 10 exchanges with live Hyperliquid WebSocket streaming and an end-to-end typed Hono RPC client (`hc<CryptoMarketApp>`).

No API keys are required for market data. Every exchange request goes through its typed TypeScript SDK from [Siebly](https://siebly.io) ([siebly.com](https://siebly.com)) with zero hand-rolled exchange REST clients or hardcoded exchange URLs.

## Architecture

```text
                        +-----------------------------+
  HTTP / Hono RPC  ---> |  createCryptoMarketApp()    | ---> Lazy cached Siebly SDK REST clients
  (REST JSON)           |  Hono v4 + Zod validation   |      (10 exchanges, zero API keys)
                        +-----------------------------+
                                       |
  SSE client       ---> GET /api/hyperliquid/stream?coin=BTC
  (EventSource)                        |
                        +-----------------------------+
                        |  @siebly/hyperliquid-api    | ---> Live l2Book + activeAssetCtx
                        |  WebsocketClient            |      frames + 15s keepalive pings
                        +-----------------------------+
```

## Features

- **End-to-end typed Hono RPC**: chained Hono route definitions exported as `CryptoMarketApp`, paired with `createMarketApiClient(baseUrl)` via `hono/client`.
- **10 exchanges out of the box**: Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX.
- **Lazy per-exchange client caching**: `getPublicClient()` and `getHtxFuturesClient()` reuse SDK instances across requests (with separate mainnet and testnet Hyperliquid instances).
- **Live Hyperliquid SSE bridge**: `GET /api/hyperliquid/stream?coin=BTC` subscribes to Hyperliquid `l2Book` and `activeAssetCtx` over WebSockets using `@siebly/hyperliquid-api` and streams Server-Sent Events with idempotent cleanup on disconnect.
- **Cross-exchange ticker aggregation**: `GET /api/tickers?base=BTC&exchanges=all` fans out in parallel, deduplicates exchanges, and computes best bid venue, best ask venue, and cross-venue spread in basis points.
- **Built-in market analytics**: pure zero-network helpers (`hono-crypto-market-api/analytics`) and four typed `/api/analytics/*` routes for order book imbalance, cross-exchange dispersion, candle VWAP/returns, and Hyperliquid funding extremes.
- **Strict query validation**: unknown exchanges, blank/malformed symbols, invalid candle intervals, and out-of-range numeric parameters return structured HTTP 400 JSON; unknown routes return HTTP 404 JSON.

## Quick start

```bash
git clone https://github.com/harbourlark/hono-crypto-market-api.git
cd hono-crypto-market-api
npm install
npm run build
npm start
```

The server listens on `http://127.0.0.1:3088` by default. Run the live zero-key mainnet smoke test (including live Hyperliquid SSE streaming and HTTP 400/404 validation checks) with:

```bash
npm run smoke
```

## CLI options

```bash
hono-crypto-market-api --port 3088 --host 127.0.0.1
```

| Flag | Env var | Default | Description |
| --- | --- | --- | --- |
| `--port <n>` / `--port=<n>` | `PORT` | `3088` | HTTP port to bind (`0` picks an ephemeral port) |
| `--host <ip>` / `--host=<ip>` | `HOST` | `127.0.0.1` | Bind address |
| `--testnet` | `HYPERLIQUID_TESTNET=true` | `false` | Use Hyperliquid testnet for REST and SSE routes |
| `--quiet` | - | `false` | Disable Hono request logging middleware |
| `-v, --version` | - | - | Print version and exit |
| `-h, --help` | - | - | Print usage and exit |

## HTTP & SSE API reference

| Method & Path | Query params | Description |
| --- | --- | --- |
| `GET /` | - | Service metadata, version, supported exchanges, and route list |
| `GET /api/health` | - | Health check (`{ ok, testnet, count, exchanges }`) |
| `GET /api/exchanges` | - | Metadata and capabilities for all 10 supported exchanges |
| `GET /api/ticker` | `exchange` (default `hyperliquid`), `base` or `symbol` (default `BTC`) | Top-of-book bid, ask, mid price, spread (bps), and latency |
| `GET /api/tickers` | `base` or `symbol` (default `BTC`), `exchanges` (`all` or comma-separated list) | Parallel multi-exchange ticker comparison with best bid/ask venues |
| `GET /api/orderbook` | `exchange`, `base` or `symbol`, `depth` (1-100, default 20) | Normalised L2 bids and asks with spread in bps |
| `GET /api/candles` | `exchange`, `base` or `symbol`, `quote` (default `USDT`), `interval` (`1m|5m|15m|1h|4h|1d`), `limit` (1-500, default 24) | Normalised OHLCV candlesticks sorted ascending by timestamp |
| `GET /api/hyperliquid/funding` | `coins` (optional comma-separated list), `limit` (1-100, default 15) | Hyperliquid perpetual funding rates, annualised %, open interest, and 24h notional volume |
| `GET /api/hyperliquid/stream` | `coin` or `symbol` (default `BTC`) | Live SSE stream of `ready`, `l2Book`, `activeAssetCtx`, `ping`, and `error` events |
| `GET /api/analytics/orderbook` | `exchange`, `base` or `symbol`, `depth` (1-100), `levels` (default 10) | Bid/ask volume, notional depth, and order book imbalance ratios |
| `GET /api/analytics/spread` | `base` or `symbol`, `exchanges` (`all` or comma-separated list) | Cross-exchange median mid price, dispersion (bps), and tightest/widest venues |
| `GET /api/analytics/candles` | `exchange`, `base` or `symbol`, `quote`, `interval`, `limit` | Period return %, total volume, VWAP, and average bar range (bps) |
| `GET /api/analytics/hyperliquid/funding` | `coins` (optional), `limit` (1-100), `topN` (1-50, default 5) | Ranked highest-positive, most-negative, and top-open-interest Hyperliquid perpetual funding markets |

### Example curl commands

```bash
# Cross-exchange BTC ticker comparison across all 10 exchanges
curl "http://127.0.0.1:3088/api/tickers?base=BTC&exchanges=all"

# Hyperliquid ETH L2 order book (top 10 levels)
curl "http://127.0.0.1:3088/api/orderbook?exchange=hyperliquid&base=ETH&depth=10"

# Binance 1h BTC candlesticks
curl "http://127.0.0.1:3088/api/candles?exchange=binance&base=BTC&interval=1h&limit=24"

# Hyperliquid perpetual funding rates
curl "http://127.0.0.1:3088/api/hyperliquid/funding?coins=BTC,ETH,SOL"

# Live Hyperliquid WebSocket-to-SSE stream
curl -N "http://127.0.0.1:3088/api/hyperliquid/stream?coin=BTC"
```

## Typed Hono RPC client

```ts
import { createMarketApiClient } from "hono-crypto-market-api/client";

const client = createMarketApiClient("http://127.0.0.1:3088");

const res = await client.api.tickers.$get({
  query: { base: "BTC", exchanges: "hyperliquid,binance,bybit,okx" },
});
const summary = await res.json();
console.log(summary);
```

## Pure analytics subpath

Import the zero-network analytics helpers directly from `hono-crypto-market-api/analytics`:

```ts
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCandles,
  summariseCrossExchangeSpread,
} from "hono-crypto-market-api/analytics";
```

Run the deterministic unit test suite (zero network calls) with:

```bash
npm test
```

## Programmatic library usage

You can embed the Hono app directly in your own Node.js server or call the normalised market data helpers without starting HTTP:

```ts
import {
  createCryptoMarketApp,
  fetchExchangeCandles,
  fetchExchangeOrderBook,
  fetchHyperliquidFunding,
  fetchMultiExchangeTickers,
} from "hono-crypto-market-api";

const app = createCryptoMarketApp({ testnet: false, enableLogger: true });

const [book, funding, tickers, candles] = await Promise.all([
  fetchExchangeOrderBook("hyperliquid", "BTC", 10),
  fetchHyperliquidFunding(["BTC", "ETH", "SOL"]),
  fetchMultiExchangeTickers("ETH", ["hyperliquid", "binance", "coinbase", "kraken"]),
  fetchExchangeCandles({ exchange: "okx", symbol: "BTC", interval: "1h", limit: 12 }),
]);
```

## Supported exchanges and Siebly SDKs

All 10 active Siebly JavaScript/TypeScript SDKs are wired in with zero hardcoded exchange URLs. Browse the full documentation at [docs.siebly.com](https://docs.siebly.com/) (Hyperliquid guide at [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/)) and explore the SDKs on [siebly.io](https://siebly.io) and [siebly.com](https://siebly.com).

| Exchange | Market format | npm package | GitHub repository |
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

## Security guidance

This gateway only reads public market data and requires no credentials. If you extend it with authenticated account or trading endpoints:

- Apply strict IP whitelists on every exchange API key.
- Grant only the minimum permissions needed for the capabilities your service actually uses (never enable withdrawals on trading or market-data keys).
- For Hyperliquid authenticated flows, use a dedicated API/agent wallet with limited permissions rather than exposing your master wallet private key.
- Keep secrets in environment variables or a secret manager, never committed to source control.

See [SECURITY.md](./SECURITY.md) for reporting vulnerabilities.

## Troubleshooting

- **One exchange fails in `/api/tickers`**: `fetchMultiExchangeTickers()` uses `Promise.allSettled()` so partial venue outages or regional restrictions (such as Binance geo-fencing in certain regions) return successful venues in `tickers` and list failed venues in `errors` without failing the whole request.
- **SSE connection closes behind a reverse proxy**: ensure proxy buffering is disabled (`X-Accel-Buffering: no` in Nginx) and idle timeouts exceed the 15-second keepalive `ping` interval.
- **Unknown symbol on a venue**: base assets are normalised automatically (for example `BTCUSDT` -> `BTC`, and Kraken maps `BTC` to `XBTUSD`). If a token is not listed on a specific venue, that exchange returns an upstream error.

## Related projects

- [hyperliquid-api-mcp](https://github.com/harbourlark/hyperliquid-api-mcp) - MCP server for Hyperliquid market data, funding, and account inspection
- [crypto-exchange-mcp-server](https://github.com/harbourlark/crypto-exchange-mcp-server) - Multi-exchange MCP server across all 10 active Siebly SDKs
- [trpc-crypto-market-api](https://github.com/harbourlark/trpc-crypto-market-api) - Typed tRPC v11 crypto market data router and SSE subscription client
- [hyperliquid-live-chart](https://github.com/harbourlark/hyperliquid-live-chart) - Real-time TradingView Lightweight Charts starter for Hyperliquid
- [crypto-cloudflare-agent](https://github.com/harbourlark/crypto-cloudflare-agent) - Cloudflare Agents SDK starter for crypto market monitoring

## Licence

MIT - see [LICENSE](./LICENSE).
