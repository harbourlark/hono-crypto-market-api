import { hc } from "hono/client";
import type { CryptoMarketApp } from "./app.js";

/** Creates an end-to-end typed Hono RPC client for a running hono-crypto-market-api server. */
export function createMarketApiClient(baseUrl: string) {
  return hc<CryptoMarketApp>(baseUrl);
}

export type MarketApiClient = ReturnType<typeof createMarketApiClient>;
