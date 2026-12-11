import { describe, expect, it } from "vitest";
import {
  LocalReadingsRepository,
  type ReadingsRepository,
} from "@/lib/readingsRepository";
import { SEED_READING_TEMPLATES } from "@/lib/readingsTemplates";

export function runReadingsRepositoryContractTests(
  label: string,
  createRepo: () => ReadingsRepository
) {
  describe(`ReadingsRepository contract: ${label}`, () => {
    it("lists active seed templates including weight and blood_pressure", async () => {
      const repo = createRepo();
      const templates = await repo.listTemplates();
      const slugs = templates.map((t) => t.slug);
      expect(slugs).toContain("weight");
      expect(slugs).toContain("blood_pressure");
      expect(slugs).toContain("resting_pulse");
      expect(slugs).toContain("oxygen");
      expect(slugs).toContain("temperature");
      expect(slugs).toContain("blank");
    });

    it("creates, updates, reorders, and deletes series with pinned always first", async () => {
      const repo = createRepo();
      const a = await repo.createSeries({
        templateSlug: "weight",
        name: "Weight",
        unit: "lb",
        pinLevel: "normal",
      });
      const b = await repo.createSeries({
        templateSlug: "resting_pulse",
        name: "Resting pulse",
        unit: "bpm",
        pinLevel: "pinned",
      });
      const c = await repo.createSeries({
        templateSlug: "oxygen",
        name: "Oxygen",
        unit: "%",
        pinLevel: "normal",
      });

      // Copies starting range from template at creation
      expect(a.bandMin).toBe(120);
      expect(a.bandMax).toBe(161);

      // Pinned sorts first
      const initial = await repo.listSeries();
      expect(initial[0].id).toBe(b.id);

      // Reorder puts c before a, while pinned b stays first
      await repo.reorderSeries([c.id, a.id, b.id]);
      const reordered = await repo.listSeries();
      expect(reordered.map((s) => s.id)).toEqual([b.id, c.id, a.id]);

      // Update series
      const updated = await repo.updateSeries(a.id, {
        bandMin: 135,
        bandMax: 150,
        userEdited: true,
      });
      expect(updated.bandMin).toBe(135);
      expect(updated.bandMax).toBe(150);
      expect(updated.userEdited).toBe(true);

      // Delete series
      await repo.deleteSeries(c.id);
      const afterDelete = await repo.listSeries();
      expect(afterDelete.map((s) => s.id)).toEqual([b.id, a.id]);
    });

    it("creates, lists (newest first), updates, and deletes readings", async () => {
      const repo = createRepo();
      const s = await repo.createSeries({
        templateSlug: "blood_pressure",
        name: "Blood pressure",
        unit: "mmHg",
        kind: "pair",
      });

      const r1 = await repo.createReading({
        seriesId: s.id,
        value: 118,
        value2: 76,
        recordedAt: "2026-10-01T08:00:00.000Z",
        note: "Morning",
      });
      const r2 = await repo.createReading({
        seriesId: s.id,
        value: 112,
        value2: 60,
        recordedAt: "2026-11-01T08:00:00.000Z",
      });

      const list = await repo.listReadings(s.id);
      expect(list.map((r) => r.id)).toEqual([r2.id, r1.id]);

      const updated = await repo.updateReading(r1.id, { value: 115, note: "Edited" });
      expect(updated.value).toBe(115);
      expect(updated.note).toBe("Edited");

      await repo.deleteReading(r2.id);
      const after = await repo.listReadings(s.id);
      expect(after.map((r) => r.id)).toEqual([r1.id]);
    });

    it("replaces AI messages and resets series to template", async () => {
      const repo = createRepo();
      const s = await repo.createSeries({
        templateSlug: "weight",
        name: "Weight",
        unit: "lb",
        bandMin: 135,
        bandMax: 150,
        aiOverrides: { bandMin: 135, bandMax: 150 },
        aiVersion: 1,
      });

      await repo.replaceSeriesMessages(s.id, [
        { trigger: "in_range", text: "Back inside 135-150 lb." },
        { trigger: "above_range", text: "Above your range today." },
      ]);
      const msgs = await repo.listSeriesMessages(s.id);
      expect(msgs).toHaveLength(2);

      const reset = await repo.resetSeriesToTemplate(s.id);
      expect(reset.aiOverrides).toBeNull();
      expect(reset.aiVersion).toBeNull();
      expect(reset.bandMin).toBe(120);
      expect(reset.bandMax).toBe(161);

      const msgsAfter = await repo.listSeriesMessages(s.id);
      expect(msgsAfter).toHaveLength(0);
    });
  });
}

runReadingsRepositoryContractTests("LocalReadingsRepository", () => {
  return new LocalReadingsRepository({
    storageKey: `test.readings.${Math.random()}`,
    templates: SEED_READING_TEMPLATES,
  });
});

describe("Seed templates copy hygiene", () => {
  it("contains no medical or advice wording in template messages", () => {
    const banned = /\b(normal|healthy|dangerous|should|recommend|diagnos)/i;
    for (const tpl of SEED_READING_TEMPLATES) {
      expect(tpl.name).not.toMatch(banned);
      for (const msg of tpl.messages) {
        expect(msg.text).not.toMatch(banned);
      }
    }
  });
});
