import { describe, expect, it } from "vitest";
import { parseRobinhoodCsv, robinhoodCandidateToTradeImport } from "@/lib/robinhoodCsv";
import {
  matchOpenTradesForClose,
  matchTradesForImport,
} from "@/lib/tradeDuplicate";
import type { Trade } from "@/types/trade";

const csv = [
  "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount",
  "9/30/2026,9/30/2026,10/1/2026,SPCX,SPCX 10/30/2026 Put $135.00,BTC,1,$1.71,($171.04)",
  "9/30/2026,9/30/2026,10/1/2026,SPCX,SPCX 10/30/2026 Put $115.00,STC,1,$0.27,$26.94",
  "9/30/2026,9/30/2026,10/1/2026,SPCX,SPCX 10/30/2026 Put $125.00,STC,1,$0.63,$62.94",
  "9/30/2026,9/30/2026,10/1/2026,SPCX,SPCX 10/30/2026 Put $130.00,BTC,1,$1.03,($103.04)",
  "9/25/2026,9/25/2026,9/28/2026,SPCX,SPCX 10/30/2026 Put $135.00,STO,1,$2.95,$294.94",
  "9/25/2026,9/25/2026,9/28/2026,SPCX,SPCX 10/30/2026 Put $115.00,BTO,1,$0.50,($50.04)",
].join("\n");

function openTrade(overrides: Partial<Trade>): Trade {
  return {
    id: "open",
    ticker: "SPCX",
    strategy: "Put Credit Spread",
    contracts: 1,
    expiry: "2026-10-30",
    openDate: "2026-09-20",
    shortStrike: 130,
    longStrike: 125,
    callShortStrike: null,
    callLongStrike: null,
    stockPriceOpen: 0,
    iv: 0,
    delta: 0,
    sigma: 0,
    theta: 0,
    premiumOpen: 2,
    status: "open",
    closeDate: null,
    stockPriceClose: null,
    premiumClose: null,
    notes: "",
    createdAt: "2026-09-20T00:00:00Z",
    updatedAt: "2026-09-20T00:00:00Z",
    ...overrides,
  };
}

describe("robinhood csv spreads", () => {
  it("closes a spread that opened in the file and pairs a close-only spread", () => {
    const parsed = parseRobinhoodCsv(csv);
    const spreads = parsed.candidates
      .filter((item) => item.ticker === "SPCX")
      .map((item) => ({
        strategy: item.strategy,
        status: item.status,
        shortStrike: item.shortStrike,
        longStrike: item.longStrike,
        openDate: item.openDate,
        closeDate: item.closeDate,
        premiumOpen: item.premiumOpen,
        premiumClose: item.premiumClose,
        openingMissing: Boolean(item.openingMissing),
      }));

    expect(spreads).toEqual([
      {
        strategy: "Put Credit Spread",
        status: "closed",
        shortStrike: 135,
        longStrike: 115,
        openDate: "2026-09-25",
        closeDate: "2026-09-30",
        premiumOpen: 2.45,
        premiumClose: 1.44,
        openingMissing: false,
      },
      {
        strategy: "Put Credit Spread",
        status: "closed",
        shortStrike: 130,
        longStrike: 125,
        openDate: "2026-09-30",
        closeDate: "2026-09-30",
        premiumOpen: 0,
        premiumClose: 0.4,
        openingMissing: true,
      },
    ]);
  });

  it("matches each closed spread to the open trade with the same strikes", () => {
    const parsed = parseRobinhoodCsv(csv);
    const imports = parsed.candidates.map(robinhoodCandidateToTradeImport);
    const opens = [
      openTrade({ id: "wide", shortStrike: 135, longStrike: 115, openDate: "2026-09-25", premiumOpen: 2.45 }),
      openTrade({ id: "tight", shortStrike: 130, longStrike: 125, openDate: "2026-09-20", premiumOpen: 1.8 }),
    ];
    expect(matchOpenTradesForClose(opens, imports).map((trade) => trade?.id)).toEqual([
      "wide",
      "tight",
    ]);
  });

  it("reconciles an imported open spread with a manually entered position", () => {
    const manual = openTrade({
      ticker: "TSLA",
      expiry: "2026-10-16",
      shortStrike: 335,
      longStrike: 325,
      openDate: "2026-09-27",
      premiumOpen: 3,
    });
    const imported = {
      ...robinhoodCandidateToTradeImport(parseRobinhoodCsv([
        "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount",
        "9/28/2026,9/28/2026,9/29/2026,TSLA,TSLA 10/16/2026 Put $325.00,BTO,1,$2.25,($225.04)",
        "9/28/2026,9/28/2026,9/29/2026,TSLA,TSLA 10/16/2026 Put $335.00,STO,1,$3.85,$384.94",
      ].join("\n")).candidates[0]),
    };

    expect(matchTradesForImport([manual], [imported])[0]?.id).toBe(manual.id);
  });

  it("pairs two same-day put credit spread closes in file order", () => {
    const parsed = parseRobinhoodCsv(
      [
        "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount",
        '10/9/2026,10/9/2026,10/13/2026,GOOG,GOOG 10/16/2026 Put $310.00,STC,1,$0.10,$9.95',
        '10/9/2026,10/9/2026,10/13/2026,GOOG,GOOG 10/16/2026 Put $330.00,BTC,1,$0.51,($51.04)',
        '10/9/2026,10/9/2026,10/13/2026,GOOG,GOOG 10/16/2026 Put $305.00,STC,1,$0.07,$6.95',
        '10/9/2026,10/9/2026,10/13/2026,GOOG,GOOG 10/16/2026 Put $325.00,BTC,1,$0.29,($29.04)',
      ].join("\n")
    );
    const spreads = parsed.candidates.map((item) => ({
      strategy: item.strategy,
      status: item.status,
      shortStrike: item.shortStrike,
      longStrike: item.longStrike,
      closeDate: item.closeDate,
      openingMissing: Boolean(item.openingMissing),
    }));

    expect(spreads).toEqual([
      {
        strategy: "Put Credit Spread",
        status: "closed",
        shortStrike: 330,
        longStrike: 310,
        closeDate: "2026-10-09",
        openingMissing: true,
      },
      {
        strategy: "Put Credit Spread",
        status: "closed",
        shortStrike: 325,
        longStrike: 305,
        closeDate: "2026-10-09",
        openingMissing: true,
      },
    ]);

    const imports = parsed.candidates.map(robinhoodCandidateToTradeImport);
    const opens = [
      openTrade({
        id: "wide",
        ticker: "GOOG",
        expiry: "2026-10-16",
        shortStrike: 330,
        longStrike: 310,
      }),
      openTrade({
        id: "tight",
        ticker: "GOOG",
        expiry: "2026-10-16",
        shortStrike: 325,
        longStrike: 305,
      }),
    ];
    expect(matchOpenTradesForClose(opens, imports).map((trade) => trade?.id)).toEqual([
      "wide",
      "tight",
    ]);
  });

  it("reconstructs a spread expiration from a later file", () => {
    const parsed = parseRobinhoodCsv(
      [
        "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount",
        "9/25/2026,9/25/2026,9/28/2026,COST,COST 9/25/2026 Put $900.00,OEXP,1,,",
        "9/25/2026,9/25/2026,9/28/2026,COST,COST 9/25/2026 Put $895.00,OEXP,1S,,",
      ].join("\n")
    );

    expect(parsed.candidates).toHaveLength(1);
    expect(parsed.candidates[0]).toMatchObject({
      ticker: "COST",
      strategy: "Put Credit Spread",
      status: "closed",
      shortStrike: 900,
      longStrike: 895,
      closeDate: "2026-09-25",
      premiumClose: 0,
      closeReason: "expired",
      openingMissing: true,
    });

    const existing = openTrade({
      id: "cost",
      ticker: "COST",
      expiry: "2026-09-25",
      openDate: "2026-08-28",
      shortStrike: 900,
      longStrike: 895,
    });
    const imported = parsed.candidates.map(robinhoodCandidateToTradeImport);
    expect(matchOpenTradesForClose([existing], imported)[0]?.id).toBe("cost");
  });

  it("does not attach a close to a spread opened later", () => {
    const parsed = parseRobinhoodCsv(
      [
        "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount",
        "10/9/2026,10/9/2026,10/13/2026,GOOG,GOOG 10/16/2026 Put $305.00,STC,1,$0.07,$6.95",
        "10/9/2026,10/9/2026,10/13/2026,GOOG,GOOG 10/16/2026 Put $325.00,BTC,1,$0.29,($29.04)",
        "10/8/2026,10/8/2026,10/9/2026,GOOG,GOOG 10/16/2026 Put $305.00,BTO,1,$0.15,($15.04)",
        "10/8/2026,10/8/2026,10/9/2026,GOOG,GOOG 10/16/2026 Put $325.00,STO,1,$0.85,$84.94",
        "9/30/2026,9/30/2026,10/1/2026,GOOG,GOOG 10/16/2026 Put $305.00,STC,1,$0.46,$45.94",
        "9/30/2026,9/30/2026,10/1/2026,GOOG,GOOG 10/16/2026 Put $325.00,BTC,1,$2.02,($202.04)",
      ].join("\n")
    );

    expect(
      parsed.candidates.map((candidate) => ({
        status: candidate.status,
        openDate: candidate.openDate,
        closeDate: candidate.closeDate,
        shortStrike: candidate.shortStrike,
        longStrike: candidate.longStrike,
        openingMissing: Boolean(candidate.openingMissing),
      }))
    ).toEqual([
      {
        status: "closed",
        openDate: "2026-09-30",
        closeDate: "2026-09-30",
        shortStrike: 325,
        longStrike: 305,
        openingMissing: true,
      },
      {
        status: "closed",
        openDate: "2026-10-08",
        closeDate: "2026-10-09",
        shortStrike: 325,
        longStrike: 305,
        openingMissing: false,
      },
    ]);
  });

  it("pairs identical spreads opened the same day in file order instead of splitting them into single legs", () => {
    const rows = [
      "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount",
      "11/11/2026,11/11/2026,11/12/2026,CRWV,CRWV 11/20/2026 Put $35.00,STC,1,$0.04,$3.95",
      "11/11/2026,11/11/2026,11/12/2026,CRWV,CRWV 11/20/2026 Put $40.00,BTC,1,$0.08,($8.04)",
      "11/11/2026,11/11/2026,11/12/2026,CRWV,CRWV 11/20/2026 Put $35.00,STC,1,$0.05,$4.95",
      "11/11/2026,11/11/2026,11/12/2026,CRWV,CRWV 11/20/2026 Put $40.00,BTC,1,$0.10,($10.04)",
      "11/2/2026,11/2/2026,11/3/2026,CRWV,CRWV 11/20/2026 Put $35.00,BTO,1,$0.99,($99.04)",
      "11/2/2026,11/2/2026,11/3/2026,CRWV,CRWV 11/20/2026 Put $40.00,STO,1,$1.95,$194.95",
      "11/2/2026,11/2/2026,11/3/2026,CRWV,CRWV 11/20/2026 Put $35.00,BTO,1,$0.83,($83.04)",
      "11/2/2026,11/2/2026,11/3/2026,CRWV,CRWV 11/20/2026 Put $40.00,STO,1,$1.67,$166.95",
    ].join("\n");
    const { candidates } = parseRobinhoodCsv(rows);
    expect(candidates).toHaveLength(2);
    for (const candidate of candidates) {
      expect(candidate).toMatchObject({
        strategy: "Put Credit Spread",
        shortStrike: 40,
        longStrike: 35,
        status: "closed",
        confidence: "ready",
      });
    }
    const credits = candidates.map((c) => Number(c.premiumOpen.toFixed(2))).sort();
    expect(credits).toEqual([0.84, 0.96]);
    // Total credit is the same however the legs are paired.
    expect(candidates.reduce((sum, c) => sum + c.premiumOpen, 0)).toBeCloseTo(1.95 - 0.99 + (1.67 - 0.83));
  });

  it("still splits an ambiguous group whose strikes differ", () => {
    const rows = [
      "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount",
      "11/2/2026,11/2/2026,11/3/2026,ABC,ABC 11/20/2026 Put $40.00,STO,1,$1.95,$194.95",
      "11/2/2026,11/2/2026,11/3/2026,ABC,ABC 11/20/2026 Put $50.00,STO,1,$1.67,$166.95",
      "11/2/2026,11/2/2026,11/3/2026,ABC,ABC 11/20/2026 Put $35.00,BTO,1,$0.99,($99.04)",
      "11/2/2026,11/2/2026,11/3/2026,ABC,ABC 11/20/2026 Put $45.00,BTO,1,$0.83,($83.04)",
    ].join("\n");
    const { candidates } = parseRobinhoodCsv(rows);
    expect(candidates.every((c) => c.confidence === "needs_review")).toBe(true);
  });

  const HEADER = "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount";

  it("links a long leg sold the day after its spread was assigned, instead of leaving an orphan", () => {
    const { candidates, summary } = parseRobinhoodCsv(
      [
        HEADER,
        "11/20/2026,11/20/2026,11/23/2026,HOOD,HOOD 12/11/2026 Put $70.00,STC,1,$8.00,$799.94",
        "11/19/2026,11/19/2026,11/20/2026,HOOD,Option Expiration for HOOD 12/11/2026 Put $102.00,OASGN,1,,",
        "10/30/2026,10/30/2026,11/2/2026,HOOD,HOOD 12/11/2026 Put $102.00,STO,1,$20.48,$2047.91",
        "10/30/2026,10/30/2026,11/2/2026,HOOD,HOOD 12/11/2026 Put $70.00,BTO,1,$2.27,($227.04)",
      ].join("\n")
    );
    expect(summary.needsReviewCount).toBe(0);
    expect(candidates).toHaveLength(2);
    const spread = candidates.find((c) => c.strategy === "Put Credit Spread")!;
    const tail = candidates.find((c) => c.strategy === "Long Put")!;
    expect(spread).toMatchObject({ closeReason: "assigned", premiumClose: 0, confidence: "ready" });
    expect(tail).toMatchObject({
      status: "closed",
      shortStrike: 70,
      premiumOpen: 0,
      premiumClose: 8,
      openDate: "2026-10-30",
      closeDate: "2026-11-20",
      confidence: "ready",
    });
    // The spread already nets the long leg's cost, so credit + sale proceeds is the true option cash.
    const pnl = (c: (typeof candidates)[number]) =>
      (c.strategy === "Long Put" ? -1 : 1) * (c.premiumOpen - (c.premiumClose ?? 0)) * c.contracts * 100;
    expect(pnl(spread) + pnl(tail)).toBeCloseTo((20.48 - 2.27) * 100 + 800);
  });

  it("attaches an exercised long leg to its assigned spread without adding a trade", () => {
    const { candidates, summary } = parseRobinhoodCsv(
      [
        HEADER,
        "10/30/2026,10/30/2026,11/2/2026,GOOG,Option Expiration for GOOG 11/6/2026 Put $315.00,OEXCS,1S,,",
        "10/29/2026,10/29/2026,10/30/2026,GOOG,Option Expiration for GOOG 11/6/2026 Put $325.00,OASGN,1,,",
        "10/21/2026,10/21/2026,10/22/2026,GOOG,GOOG 11/6/2026 Put $315.00,BTO,1,$5.25,($525.04)",
        "10/21/2026,10/21/2026,10/22/2026,GOOG,GOOG 11/6/2026 Put $325.00,STO,1,$8.85,$884.94",
      ].join("\n")
    );
    expect(summary.needsReviewCount).toBe(0);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].rawEventRefs.map((ref) => ref.transCode)).toContain("OEXCS");
  });

  it("loads a close whose opening predates the file as a ready, close-only trade", () => {
    const { candidates, summary } = parseRobinhoodCsv(
      [HEADER, "3/11/2026,3/11/2026,3/12/2026,QQQ,QQQ 6/30/2026 Call $565.00,STC,1,$63.00,$6299.95"].join("\n")
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      strategy: "Long Call",
      status: "closed",
      confidence: "ready",
      openingMissing: true,
      premiumOpen: 0,
    });
    // Profit is unknown without the opening cost, so it stays out of the monthly totals.
    expect(summary.needsReviewCount).toBe(0);
    expect(Object.keys(summary.monthlyRealizedPnl)).toHaveLength(0);
  });
});