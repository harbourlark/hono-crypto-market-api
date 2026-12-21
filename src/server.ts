#!/usr/bin/env node
import { serve } from "@hono/node-server";
import { realpathSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createCryptoMarketApp } from "./app.js";

const PACKAGE_VERSION = "0.1.1";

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

function parsePort(raw: string, source: string): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65_535 || String(parsed) !== raw.trim()) {
    throw new Error(`Invalid port "${raw}" from ${source}. Expected an integer between 0 and 65535.`);
  }
  return parsed;
}

export async function startServer(options: ServerOptions = {}): Promise<RunningMarketServer> {
  const port =
    options.port !== undefined
      ? options.port
      : process.env.PORT !== undefined
        ? parsePort(process.env.PORT, "PORT")
        : 3088;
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

function printHelp(): void {
  console.log(`Usage: hono-crypto-market-api [options]

Start a typed Hono v4 REST and SSE crypto market data gateway across 10 exchanges.
No API keys required.

Options:
  --port <n>     HTTP port to listen on (default: 3088, or PORT env)
  --host <ip>    Bind host (default: 127.0.0.1, or HOST env)
  --testnet      Use Hyperliquid testnet for REST and SSE endpoints
  --quiet        Disable request logging
  -v, --version  Print version and exit
  -h, --help     Show this help message
`);
}

function parseCliArgs(argv: string[]): ServerOptions {
  let port: number | undefined;
  let host: string | undefined;
  let testnet = process.env.HYPERLIQUID_TESTNET === "true";
  let enableLogger = true;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port") {
      const next = argv[++i];
      if (!next) {
        console.error("Error: --port requires a value.");
        process.exit(2);
      }
      port = parsePort(next, "--port");
    } else if (arg.startsWith("--port=")) {
      port = parsePort(arg.slice("--port=".length), "--port");
    } else if (arg === "--host") {
      const next = argv[++i];
      if (!next) {
        console.error("Error: --host requires a value.");
        process.exit(2);
      }
      host = next;
    } else if (arg.startsWith("--host=")) {
      host = arg.slice("--host=".length);
    } else if (arg === "--testnet") {
      testnet = true;
    } else if (arg === "--quiet") {
      enableLogger = false;
    } else if (arg === "--version" || arg === "-v") {
      console.log(PACKAGE_VERSION);
      process.exit(0);
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else {
      console.error(`Error: unknown option "${arg}". Run with --help for usage.`);
      process.exit(2);
    }
  }

  return { port, host, testnet, enableLogger };
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return fileURLToPath(import.meta.url) === process.argv[1];
  }
}

if (isMainModule()) {
  let opts: ServerOptions;
  try {
    opts = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }

  const running = await startServer(opts);
  console.log(
    `hono-crypto-market-api v${PACKAGE_VERSION} listening on ${running.baseUrl} (testnet=${Boolean(opts.testnet)})`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down...`);
    try {
      await running.close();
      process.exit(0);
    } catch (err) {
      console.error("Error during shutdown:", err);
      process.exit(1);
    }
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}
