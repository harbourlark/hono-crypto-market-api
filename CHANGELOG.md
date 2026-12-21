# Changelog

All notable changes to this project will be documented in this file.

## [0.2.0] - 2026-12-22

### Added
- Pure zero-network market analytics module (`src/analytics.ts`, exported from root and `hono-crypto-market-api/analytics` subpath): `computeOrderBookImbalance`, `summariseCrossExchangeSpread`, `summariseCandles`, and `rankHyperliquidFundingExtremes`.
- Four new typed Hono v4 analytics routes (also typed on `hc<CryptoMarketApp>`):
  - `GET /api/analytics/orderbook`
  - `GET /api/analytics/spread`
  - `GET /api/analytics/candles`
  - `GET /api/analytics/hyperliquid/funding`
- Deterministic zero-network `node:test` unit test suite (`test/analytics.test.mjs`) wired into `npm test`, `prepublishOnly`, and GitHub Actions CI across Node 20 and 22.
- Live mainnet RPC checks for all four `/api/analytics/*` endpoints in `npm run smoke`.

## [0.1.1] - 2026-12-21


### Added
- Lazy per-exchange public Siebly REST client cache (`src/clients.ts`: `getPublicClient`, `getHtxFuturesClient`, `clearClientCache`) with separate Hyperliquid mainnet and testnet instances.
- `tryNormaliseBaseAsset()` helper and strict HTTP 400 validation across `base`/`symbol`/`coin`, `quote`, `coins`, and `exchanges` query parameters.
- Structured JSON 404 handler (`{ ok: false, error }`) for unknown routes.
- CLI flags `--port=<n>`, `--host=<ip>`, and `-v`/`--version`, unknown-option rejection (exit code 2), `realpathSync` entrypoint detection, and graceful `SIGINT`/`SIGTERM` shutdown.
- Expanded smoke test covering client cache reuse, exchange deduplication, HTTP 400 validation paths, and HTTP 404 JSON responses alongside live 10-exchange mainnet and Hyperliquid SSE checks.
- `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and expanded `README.md` documentation.

### Changed
- `GET /api/tickers` now rejects unknown exchange IDs with HTTP 400 instead of silently filtering them out, and deduplicates repeated valid exchanges.
- `GET /api/hyperliquid/stream` SSE teardown is now idempotent via `closeOnce()`.

## [0.1.0] - 2026-12-20

### Added
- Initial release: typed Hono v4 REST and SSE crypto market data gateway across 10 exchanges with Hono RPC client (`hc<CryptoMarketApp>`) and live Hyperliquid WebSocket-to-SSE streaming.
