import { describe, expect, it } from "vitest";
import { balanceChanges, bucketChanges, dailySeries, growthSinceStart, holdingHistory, worthMilestone } from "@/lib/banksHistory";
import type { BankAccount, BankDeposit, BankSnapshot } from "@/types/bank";

function account(balance: number): BankAccount {
  return {
    id: "a",
    country: "us",
    kind: "checking",
    institution: "Bank",
    nickname: "",
    owner: "",
    currency: "USD",
    balance,
    last4: "",
    accountNumber: "",
    routing: "",
    nominee: "",
    notes: "",
  };
}

function deposit(): BankDeposit {
  return {
    id: "d",
    country: "us",
    kind: "fd",
    institution: "Bank",
    nickname: "",
    owner: "",
    currency: "USD",
    principal: 50,
    rate: 4,
    payout: "maturity",
    startedOn: null,
    maturesOn: null,
    renew: "close",
    nominee: "",
    notes: "",
    closed: false,
  };
}

function shot(patch: Partial<BankSnapshot>): BankSnapshot {
  return {
    holdingKind: "account",
    holdingId: "a",
    amount: 100,
    currency: "USD",
    recordedOn: "2026-09-01",
    createdAt: "2026-09-01T00:00:00Z",
    ...patch,
  };
}

describe("bank history", () => {
  it("counts a same-day balance change and plots one point per day", () => {
    const snapshots = [
      shot({ amount: 100, createdAt: "2026-09-29T01:00:00Z" }),
      shot({ amount: 130, createdAt: "2026-09-29T02:00:00Z" }),
      shot({ holdingKind: "deposit", holdingId: "d", amount: 50 }),
    ];
    const growth = growthSinceStart(snapshots, [account(130)], [deposit()], "USD", null);
    expect(growth.change).toBe(30);
    expect(dailySeries(snapshots, [account(130)], [deposit()], "USD", null)).toEqual([{ date: "2026-09-01", total: 180 }]);
    expect(balanceChanges(snapshots, [account(130)], [deposit()])[0]).toMatchObject({ before: 100, after: 130, liability: false });
  });

  it("splits a range change by where the money sits", () => {
    const snapshots = [
      shot({ amount: 100, recordedOn: "2026-09-01" }),
      shot({ amount: 160, recordedOn: "2026-10-01" }),
      shot({ holdingKind: "deposit", holdingId: "d", amount: 50, recordedOn: "2026-09-01" }),
    ];
    const split = bucketChanges(snapshots, [account(160)], [deposit()], "USD", null, "2026-09-15");
    expect(split).toMatchObject({ cash: 60, deposits: 0, total: 60 });
    expect(split?.start.cash).toBe(100);
  });

  it("notices a new high, a crossed milestone, and weekly gains in a row", () => {
    const milestone = worthMilestone([
      { date: "2026-09-14", total: 440_000 },
      { date: "2026-09-21", total: 460_000 },
      { date: "2026-09-28", total: 490_000 },
      { date: "2026-10-05", total: 519_000 },
    ]);
    expect(milestone).toEqual({ newHigh: true, crossed: 500_000, weeksUp: 3 });
  });

  it("lists each distinct balance for one holding and skips repeats", () => {
    const snapshots = [
      shot({ amount: 100, recordedOn: "2026-09-01" }),
      shot({ amount: 100, recordedOn: "2026-09-05" }),
      shot({ amount: 140, recordedOn: "2026-09-10" }),
      shot({ amount: 90, recordedOn: "2026-09-20" }),
      shot({ holdingId: "other", amount: 7, recordedOn: "2026-09-02" }),
    ];
    expect(holdingHistory(snapshots, "account", "a")).toEqual([
      { recordedOn: "2026-09-01", amount: 100, currency: "USD", change: null },
      { recordedOn: "2026-09-10", amount: 140, currency: "USD", change: 40 },
      { recordedOn: "2026-09-20", amount: 90, currency: "USD", change: -50 },
    ]);
  });
});

