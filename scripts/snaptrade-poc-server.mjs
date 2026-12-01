// POC local proxy so the app can show SnapTrade data without exposing the consumer key
// to the browser. Dev only: binds to 127.0.0.1 and only answers the local dev origin.
//   node scripts/snaptrade-poc-server.mjs      then open Positions -> Brokers in the app (npm run dev)

import { createServer } from "node:http";
import { createClient, fetchPortfolio } from "./snaptrade-lib.mjs";

const PORT = Number(process.env.SNAPTRADE_POC_PORT ?? 8787);
// Next dev falls back to 3001-3005 when 3000 is busy.
const ALLOWED_ORIGINS = new Set(
  [3000, 3001, 3002, 3003, 3004, 3005].flatMap((port) => [`http://localhost:${port}`, `http://127.0.0.1:${port}`]),
);
const CACHE_MS = 60_000; // SnapTrade rate-limits per account; keep refreshes gentle.

const snaptrade = createClient();
let cache = null;
let inflight = null;

async function getPortfolio(force) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  inflight ??= fetchPortfolio(snaptrade)
    .then((data) => {
      cache = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

const server = createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method !== "GET" || url.pathname !== "/api/portfolio") {
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    res.statusCode = 403;
    res.end(JSON.stringify({ error: "Origin not allowed" }));
    return;
  }

  try {
    res.end(JSON.stringify(await getPortfolio(url.searchParams.get("refresh") === "1")));
  } catch (error) {
    const status = error?.response?.status ?? 500;
    res.statusCode = status === 429 ? 429 : 502;
    res.end(JSON.stringify({ error: `SnapTrade request failed (HTTP ${status})` }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`SnapTrade POC proxy on http://127.0.0.1:${PORT}/api/portfolio (read-only, dev only)`);
});
