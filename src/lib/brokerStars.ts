import type { Holding } from "@/lib/brokerGroups";

/** Stars on broker holdings that have no journal trade to carry the Tracked flag. Stored as holding ids. */
export const MAX_BROKER_STARS = 500;

export function normalizeBrokerStars(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && item && item.length <= 300) seen.add(item);
    if (seen.size >= MAX_BROKER_STARS) break;
  }
  return [...seen];
}

export type StarChange = {
  /** The new list of starred holding ids. */
  stars: string[];
  /** Journal trades whose Tracked flag must change so Positions and Brokers agree. */
  track: { id: string; tracked: boolean }[];
};

/**
 * Stars or unstars a set of holdings together: if every one is starred they are all unstarred, otherwise all are
 * starred. A holding already in the journal uses that trade's Tracked flag (the same star as on Positions); one
 * that isn't keeps its star here.
 */
export function toggleHoldingStars(holdings: Holding[], stars: readonly string[]): StarChange {
  const turnOn = !holdings.every((holding) => holding.starred);
  const next = new Set(stars);
  const track: StarChange["track"] = [];

  for (const holding of holdings) {
    const match = holding.kind === "structure" ? holding.match : null;
    if (turnOn) {
      if (match) {
        if (!match.tracked) track.push({ id: match.id, tracked: true });
      } else {
        next.add(holding.id);
      }
    } else {
      next.delete(holding.id);
      if (match?.tracked) track.push({ id: match.id, tracked: false });
    }
  }
  return { stars: [...next].slice(0, MAX_BROKER_STARS), track };
}
