/**
 * Pure Value-for-Money / TCO Weighted Scoring Engine for Comparative Statements (SOP §VII.2 & §VIII.4).
 *
 * Computes transparent Price, Technical, Delivery, and Warranty/TCO scores from actual vendor quote
 * data, identifying both L1 (lowest technically compliant price) and Best Value (#1 weighted score).
 * No DB dependency so both client UI and server-side CS preparation produce identical results.
 */

export type EvaluationMode = "l1" | "weighted";

export type ScoringWeights = {
  price: number;
  technical: number;
  delivery: number;
  warranty: number;
};

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  price: 60,
  technical: 20,
  delivery: 10,
  warranty: 10,
};

export type VendorQuoteForScoring = {
  vendor_id: string;
  quoted_total: number;
  meets_tech_spec: boolean;
  delivery_days: number;
  warranty_months: number;
  /** Optional 0–100 technical evaluation score for compliant vendors (defaults to 80). */
  technical_score?: number;
};

export type ScoredVendor = VendorQuoteForScoring & {
  price_score: number;
  technical_score: number;
  delivery_score: number;
  warranty_score: number;
  total_score: number;
  rank: number;
  is_l1: boolean;
  is_best_value: boolean;
  notes: string;
};

export type ScoringOutput = {
  mode: EvaluationMode;
  weights: ScoringWeights;
  l1VendorId: string | null;
  bestValueVendorId: string | null;
  recommendedDefaultVendorId: string | null;
  vendors: ScoredVendor[];
};

const round1 = (n: number) => Math.round(n * 10) / 10;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Normalize weights so they sum to 100. Falls back to DEFAULT_SCORING_WEIGHTS if invalid.
 */
export function normalizeScoringWeights(input?: Partial<ScoringWeights> | null): ScoringWeights {
  if (!input) return { ...DEFAULT_SCORING_WEIGHTS };
  const raw = {
    price: Math.max(0, Number(input.price) || 0),
    technical: Math.max(0, Number(input.technical) || 0),
    delivery: Math.max(0, Number(input.delivery) || 0),
    warranty: Math.max(0, Number(input.warranty) || 0),
  };
  const sum = raw.price + raw.technical + raw.delivery + raw.warranty;
  if (sum <= 0) return { ...DEFAULT_SCORING_WEIGHTS };
  if (Math.abs(sum - 100) < 0.01) return raw;
  return {
    price: round1((raw.price / sum) * 100),
    technical: round1((raw.technical / sum) * 100),
    delivery: round1((raw.delivery / sum) * 100),
    warranty: round1((raw.warranty / sum) * 100),
  };
}

/**
 * Score and rank vendors for a Comparative Statement.
 * Only technically compliant vendors can hold L1 or Best Value (#1).
 */
export function scoreComparativeVendors(
  vendors: VendorQuoteForScoring[],
  options?: {
    mode?: EvaluationMode;
    weights?: Partial<ScoringWeights> | null;
  },
): ScoringOutput {
  const mode: EvaluationMode = options?.mode === "weighted" ? "weighted" : "l1";
  const weights = normalizeScoringWeights(options?.weights);

  if (!vendors.length) {
    return {
      mode,
      weights,
      l1VendorId: null,
      bestValueVendorId: null,
      recommendedDefaultVendorId: null,
      vendors: [],
    };
  }

  const compliant = vendors.filter((v) => v.meets_tech_spec);
  const lowestCompliantTotal = compliant.length
    ? Math.min(...compliant.map((v) => Math.max(0, Number(v.quoted_total) || 0)))
    : Math.min(...vendors.map((v) => Math.max(0, Number(v.quoted_total) || 0)));

  const positiveDeliveries = compliant
    .map((v) => Number(v.delivery_days) || 0)
    .filter((d) => d > 0);
  const fastestDelivery = positiveDeliveries.length ? Math.min(...positiveDeliveries) : 0;

  const maxWarranty = compliant.length
    ? Math.max(...compliant.map((v) => Math.max(0, Number(v.warranty_months) || 0)))
    : 0;

  // Identify L1 strictly among technically compliant vendors
  let l1VendorId: string | null = null;
  if (compliant.length > 0) {
    const sortedByPrice = [...compliant].sort((a, b) => a.quoted_total - b.quoted_total);
    l1VendorId = sortedByPrice[0].vendor_id;
  }

  const scored: ScoredVendor[] = vendors.map((v) => {
    const quotedTotal = Math.max(0, Number(v.quoted_total) || 0);
    const deliveryDays = Number(v.delivery_days) || 0;
    const warrantyMonths = Math.max(0, Number(v.warranty_months) || 0);

    const price_score =
      quotedTotal > 0 && lowestCompliantTotal > 0
        ? clamp(round1((lowestCompliantTotal / quotedTotal) * 100), 0, 100)
        : 0;

    const technical_score = !v.meets_tech_spec
      ? 0
      : typeof v.technical_score === "number" && !Number.isNaN(v.technical_score)
        ? clamp(round1(v.technical_score), 0, 100)
        : 80;

    const delivery_score =
      deliveryDays > 0 && fastestDelivery > 0
        ? clamp(round1((fastestDelivery / deliveryDays) * 100), 0, 100)
        : 100;

    const warranty_score =
      maxWarranty > 0 ? clamp(round1((warrantyMonths / maxWarranty) * 100), 0, 100) : 100;

    const total_score = round1(
      (price_score * weights.price +
        technical_score * weights.technical +
        delivery_score * weights.delivery +
        warranty_score * weights.warranty) /
        100,
    );

    return {
      ...v,
      quoted_total: quotedTotal,
      delivery_days: deliveryDays,
      warranty_months: warrantyMonths,
      price_score,
      technical_score,
      delivery_score,
      warranty_score,
      total_score,
      rank: 0,
      is_l1: v.meets_tech_spec && v.vendor_id === l1VendorId,
      is_best_value: false,
      notes: v.meets_tech_spec
        ? `Score ${total_score}/100 (Price ${price_score}, Tech ${technical_score}, Delivery ${delivery_score}, Warranty ${warranty_score})`
        : "Failed technical specification",
    };
  });

  // Identify Best Value (#1 by weighted score among compliant vendors; lowest price breaks ties)
  const compliantScored = scored
    .filter((v) => v.meets_tech_spec)
    .sort((a, b) => b.total_score - a.total_score || a.quoted_total - b.quoted_total);
  const bestValueVendorId = compliantScored.length > 0 ? compliantScored[0].vendor_id : null;

  for (const v of scored) {
    v.is_best_value = v.meets_tech_spec && v.vendor_id === bestValueVendorId;
  }

  // Sort for display & rank assignment
  scored.sort((a, b) => {
    if (a.meets_tech_spec !== b.meets_tech_spec) return a.meets_tech_spec ? -1 : 1;
    if (mode === "weighted") {
      return b.total_score - a.total_score || a.quoted_total - b.quoted_total;
    }
    return a.quoted_total - b.quoted_total || b.total_score - a.total_score;
  });

  scored.forEach((v, idx) => {
    v.rank = idx + 1;
  });

  return {
    mode,
    weights,
    l1VendorId,
    bestValueVendorId,
    recommendedDefaultVendorId: mode === "weighted" ? bestValueVendorId : l1VendorId,
    vendors: scored,
  };
}

/**
 * Derive L1 / Best Value badges from persisted cs_line_scores rows.
 */
export function getLineScoreBadges(lines: Array<{
  vendor_id: string;
  quoted_total?: number | null;
  total_score?: number | null;
  technical_score?: number | null;
}>): { l1VendorId: string | null; bestValueVendorId: string | null } {
  if (!lines || lines.length === 0) return { l1VendorId: null, bestValueVendorId: null };
  // Compliant if technical_score > 0 (or null for legacy rows without technical_score)
  const compliant = lines.filter(
    (l) => l.technical_score === null || l.technical_score === undefined || Number(l.technical_score) > 0,
  );
  const pool = compliant.length > 0 ? compliant : lines;
  const byPrice = [...pool].sort(
    (a, b) => Number(a.quoted_total || 0) - Number(b.quoted_total || 0),
  );
  const byScore = [...pool].sort(
    (a, b) =>
      Number(b.total_score || 0) - Number(a.total_score || 0) ||
      Number(a.quoted_total || 0) - Number(b.quoted_total || 0),
  );
  return {
    l1VendorId: byPrice[0]?.vendor_id ?? null,
    bestValueVendorId: byScore[0]?.vendor_id ?? null,
  };
}

/**
 * Build an SOP-compliant Value-for-Money rationale when Best Value (#1) differs from L1.
 */
export function buildBestValueRationale(
  vendors: ScoredVendor[],
  bestValueVendorId: string | null,
  l1VendorId: string | null,
): string {
  if (!bestValueVendorId || !l1VendorId || bestValueVendorId === l1VendorId) return "";
  const best = vendors.find((v) => v.vendor_id === bestValueVendorId);
  const l1 = vendors.find((v) => v.vendor_id === l1VendorId);
  if (!best || !l1) return "";

  const advantages: string[] = [];
  if (best.warranty_months > l1.warranty_months) {
    advantages.push(`${best.warranty_months} mo warranty vs ${l1.warranty_months} mo`);
  }
  if (best.delivery_days > 0 && l1.delivery_days > 0 && best.delivery_days < l1.delivery_days) {
    advantages.push(`${best.delivery_days}d delivery vs ${l1.delivery_days}d`);
  }
  if (best.technical_score > l1.technical_score) {
    advantages.push(`technical score ${best.technical_score} vs ${l1.technical_score}`);
  }
  const detail = advantages.length > 0 ? ` (${advantages.join(", ")})` : "";
  return `Selected Best Value (#1) with weighted score ${best.total_score}/100 vs L1 ${l1.total_score}/100${detail}.`;
}

export type OverrunEvaluation = {
  hasOverrun: boolean;
  prEstimate: number;
  recommendedTotal: number;
  overrunAmount: number;
  overrunPct: number;
  requiresExecutiveEscalation: boolean;
};

/**
 * Evaluate whether the recommended CS total exceeds the approved PR estimate (SOP §8.4).
 * Overruns > 10% require at least Director (Admin & Finance) / EVP escalation.
 */
export function evaluatePrOverrun(
  prEstimateRaw: number | null | undefined,
  recommendedTotalRaw: number | null | undefined,
): OverrunEvaluation {
  const prEstimate = Math.max(0, Number(prEstimateRaw) || 0);
  const recommendedTotal = Math.max(0, Number(recommendedTotalRaw) || 0);
  const hasOverrun = prEstimate > 0 && recommendedTotal > prEstimate;
  const overrunAmount = hasOverrun ? round1(recommendedTotal - prEstimate) : 0;
  const overrunPct = hasOverrun ? round1((overrunAmount / prEstimate) * 100) : 0;
  return {
    hasOverrun,
    prEstimate,
    recommendedTotal,
    overrunAmount,
    overrunPct,
    requiresExecutiveEscalation: hasOverrun && overrunPct > 10,
  };
}
