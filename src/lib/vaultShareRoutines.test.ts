import { describe, expect, it } from "vitest";
import { randomBytes } from "@/lib/vault/encoding";
import {
  decryptRoutines,
  describeRoutineStatus,
  dueRoutines,
  encryptRoutines,
  markRoutineSent,
  resolveRoutineItems,
  routineStatus,
  type ShareRoutine,
} from "@/lib/vaultShareRoutines";
import type { VaultItem } from "@/lib/vaultRepository";

const routine = (overrides: Partial<ShareRoutine> = {}): ShareRoutine => ({
  id: "r1",
  name: "Family logins to Sam",
  recipient: { userId: "u2", displayName: "Sam", email: "sam@example.com" },
  tagIds: ["t1", "t2"],
  intervalDays: 15,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const item = (id: string, tags: string[], deletedAt?: string): VaultItem => ({
  id,
  kind: "login",
  name: id,
  tags,
  favorite: false,
  color: "#000",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt,
});

describe("Repeat share schedule", () => {
  it("is due after the interval, counted from the last send", () => {
    const sent = routine({ lastSentAt: "2026-02-01T00:00:00.000Z" });
    expect(routineStatus(sent, new Date("2026-02-10T00:00:00.000Z"))).toMatchObject({
      due: false,
      daysUntilDue: 6,
    });
    expect(routineStatus(sent, new Date("2026-02-16T00:00:00.000Z")).due).toBe(true);
  });

  it("counts from creation when it was never sent", () => {
    expect(routineStatus(routine(), new Date("2026-01-10T00:00:00.000Z")).due).toBe(false);
    expect(routineStatus(routine(), new Date("2026-01-20T00:00:00.000Z")).due).toBe(true);
  });

  it("describes upcoming, due and overdue states", () => {
    const now = new Date("2026-02-01T00:00:00.000Z");
    const describe = (overrides: Partial<ShareRoutine>) =>
      describeRoutineStatus(routineStatus(routine(overrides), now));
    expect(describe({ lastSentAt: "2026-01-25T00:00:00.000Z" })).toBe("Due in 8 days");
    expect(describe({ lastSentAt: "2026-01-17T00:00:00.000Z" })).toBe("Due today");
    expect(describe({ lastSentAt: "2026-01-10T00:00:00.000Z" })).toBe("Overdue by 7 days");
  });

  it("lists only due routines and restarts the clock after a send", () => {
    const now = new Date("2026-03-01T00:00:00.000Z");
    const list = [routine(), routine({ id: "r2", lastSentAt: "2026-02-28T00:00:00.000Z" })];
    expect(dueRoutines(list, now).map((entry) => entry.id)).toEqual(["r1"]);
    const after = markRoutineSent(list, "r1", now);
    expect(dueRoutines(after, now)).toEqual([]);
    expect(after[0].lastSentAt).toBe(now.toISOString());
  });
});

describe("Routine contents", () => {
  it("picks up items added to the tags since the last send", () => {
    const { items } = resolveRoutineItems(
      routine(),
      [item("a", ["t1"]), item("b", ["t2"]), item("new", ["t1"]), item("other", ["t9"])],
      ["t1", "t2"]
    );
    expect(items.map((entry) => entry.id)).toEqual(["a", "b", "new"]);
  });

  it("skips deleted items and reports tags that no longer exist", () => {
    const result = resolveRoutineItems(
      routine(),
      [item("a", ["t1"], "2026-01-02T00:00:00.000Z"), item("b", ["t1"])],
      ["t1"]
    );
    expect(result.items.map((entry) => entry.id)).toEqual(["b"]);
    expect(result.missingTagIds).toEqual(["t2"]);
  });
});

describe("Routine storage", () => {
  it("round-trips encrypted, and the stored form does not reveal recipients", async () => {
    const key = randomBytes(32);
    const stored = await encryptRoutines(key, "user-1", [routine()]);
    expect(JSON.stringify(stored)).not.toContain("sam@example.com");
    expect(await decryptRoutines(key, "user-1", stored)).toEqual([routine()]);
  });

  it("returns nothing for a wrong key, another user, or missing data", async () => {
    const stored = await encryptRoutines(randomBytes(32), "user-1", [routine()]);
    expect(await decryptRoutines(randomBytes(32), "user-1", stored)).toEqual([]);
    expect(await decryptRoutines(randomBytes(32), "user-2", undefined)).toEqual([]);
    const key = randomBytes(32);
    const mine = await encryptRoutines(key, "user-1", [routine()]);
    expect(await decryptRoutines(key, "user-2", mine)).toEqual([]);
  });
});
