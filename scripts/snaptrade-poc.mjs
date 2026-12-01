// POC: read-only SnapTrade fetch. Run locally only.
//   node scripts/snaptrade-poc.mjs accounts     (accounts + net value)
//   node scripts/snaptrade-poc.mjs holdings     (accounts + positions)
// Credentials are read from .env and are never printed.

import { fetchPortfolio } from "./snaptrade-lib.mjs";

const command = process.argv[2] ?? "holdings";
const money = (n) => (n == null ? "-" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }));

try {
  const { fetchedAt, accounts } = await fetchPortfolio();
  console.log(`Fetched ${accounts.length} account(s) at ${fetchedAt}`);

  for (const a of accounts) {
    console.log(`\n${a.broker} | ${a.name} | ${a.masked} | net ${money(a.netValue)}${a.skipped ? "  (no balance, skipped)" : ""}`);
    if (command !== "holdings") continue;
    for (const p of a.positions) {
      const label =
        p.kind === "option"
          ? `${p.symbol} ${p.expiration} ${p.strike} ${p.optionType}`
          : `${p.symbol}`;
      console.log(
        `  ${p.kind.padEnd(6)} ${label.padEnd(30)} units ${String(p.units).padStart(6)}  ` +
          `price ${String(p.price ?? "-").padStart(8)}  value ${money(p.marketValue).padStart(14)}  P&L ${money(p.pnl).padStart(12)}`,
      );
    }
  }
} catch (error) {
  const status = error?.response?.status;
  console.error(`SnapTrade request failed${status ? ` (HTTP ${status})` : ""}: ${JSON.stringify(error?.response?.data ?? error?.message)}`);
  process.exit(1);
}
