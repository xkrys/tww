const TIER_WEIGHTS: Record<string, number> = {
  apex: 10,
  supreme: 9,
  royal: 8,
  elite: 7,
  veteran: 6,
  guard: 5,
  skilled: 4,
  trained: 3,
  militia: 2,
  recruit: 1,
};

export interface ParsedTroopEntry {
  tier: string;
  rank: number;
  type: "inf" | "cav" | "arc";
  count: number;
}

export interface ParsedTroops {
  maxMarches: number | null;
  entries: ParsedTroopEntry[];
}

export interface TroopTotals {
  inf: number;
  cav: number;
  arc: number;
}

export function parseTroopsPreviewText(rawText: string): ParsedTroops {
  const marchMatch = rawText.match(/March\s*Queue[\s\S]{0,25}?(\d+)\s*\/\s*(\d+)/i);
  const maxMarches = marchMatch ? Number.parseInt(marchMatch[2], 10) : null;
  const entries: ParsedTroopEntry[] = [];
  const pattern = /(Apex|Supreme|Royal|Elite|Veteran|Guard|Skilled|Trained|Militia|Recruit)?\s*(Infantry|Cavalry|Archers?)\b[\s:.\-–—]*([0-9][0-9,\.\s]{0,12})/gi;

  for (const match of rawText.matchAll(pattern)) {
    const tier = (match[1] || "Unknown").trim();
    const rawType = match[2].toLowerCase();
    const numberMatch = match[3].match(/^\s*([0-9][0-9,\.]*)/);
    if (!numberMatch) continue;

    const count = Number.parseInt(numberMatch[1].replace(/[,\.\s]/g, ""), 10);
    if (!Number.isFinite(count) || count <= 0) continue;
    entries.push({
      tier,
      rank: TIER_WEIGHTS[tier.toLowerCase()] ?? 0,
      type: rawType.startsWith("inf") ? "inf" : rawType.startsWith("cav") ? "cav" : "arc",
      count,
    });
  }

  return { maxMarches, entries };
}

export function getTroopTotals(entries: ParsedTroopEntry[], topTierOnly: boolean): TroopTotals {
  return (["inf", "cav", "arc"] as const).reduce<TroopTotals>((totals, type) => {
    const matching = entries.filter((entry) => entry.type === type);
    if (matching.length) {
      const selected = topTierOnly
        ? matching.filter((entry) => entry.rank === Math.max(...matching.map((candidate) => candidate.rank)))
        : matching;
      totals[type] = selected.reduce((sum, entry) => sum + entry.count, 0);
    }
    return totals;
  }, { inf: 0, cav: 0, arc: 0 });
}
