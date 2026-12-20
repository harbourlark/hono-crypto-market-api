#!/usr/bin/env node
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createCryptoMarketApp } from "./app.js";

export interface ServerOptions {
  port?: number;
  host?: string;
  testnet?: boolean;
  enableLogger?: boolean;
}

export interface RunningMarketServer {
  port: number;
  host: string;
  baseUrl: string;
  close: () => Promise<void>;
}

export async function startServer(options: ServerOptions = {}): Promise<RunningMarketServer> {
  const port = options.port ?? (Number.parseInt(process.env.PORT ?? "3088", 10) || 3088);
  const host = options.host ?? process.env.HOST ?? "127.0.0.1";
  const testnet = options.testnet ?? process.env.HYPERLIQUID_TESTNET === "true";

  const app = createCryptoMarketApp({
    testnet,
    enableLogger: options.enableLogger ?? false,
  });

  const server = serve({
    fetch: app.fetch,
    port,
    hostname: host,
  });

  await new Promise<void>((resolve, reject) => {
    if (server.listening) {
      resolve();
      return;
    }
    server.once("listening", () => resolve());
    server.once("error", reject);
  });

  const addr = server.address() as AddressInfo;
  const boundPort = addr.port;
  const boundHost = addr.address;

  return {
    port: boundPort,
    host: boundHost,
    baseUrl: `http://${boundHost}:${boundPort}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

function parseCliArgs(argv: string[]): ServerOptions {
  let port: number | undefined;
  let host: string | undefined;
  let testnet = process.env.HYPERLIQUID_TESTNET === "true";
  let enableLogger = true;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port" && argv[i + 1]) {
      port = Number.parseInt(argv[++i], 10);
    } else if (arg === "--host" && argv[i + 1]) {
      host = argv[++i];
    } else if (arg === "--testnet") {
      testnet = true;
    } else if (arg === "--quiet") {
      enableLogger = false;
    } else if (arg === "--help" || arg === "-h") {
      console.log(`Usage: hono-crypto-market-api [options]

Start a typed Hono v4 REST and SSE crypto market data gateway across 10 exchanges.
No API keys required.

Options:
  --port <n>   HTTP port to listen on (default: 3088, or PORT env)
  --host <ip>  Bind host (default: 127.0.0.1, or HOST env)
  --testnet    Use Hyperliquid testnet for REST and SSE endpoints
  --quiet      Disable request logging
  -h, --help   Show this help message
`);
      process.exit(0);
    }
  }

  return { port, host, testnet, enableLogger };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  const running = await startServer(opts);
  console.log(`hono-crypto-market-api listening on ${running.baseUrl} (testnet=${Boolean(opts.testnet)})`);
}
