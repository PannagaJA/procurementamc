import assert from "node:assert/strict";
import {
  buildBestValueRationale,
  DEFAULT_SCORING_WEIGHTS,
  evaluatePrOverrun,
  getLineScoreBadges,
  normalizeScoringWeights,
  scoreComparativeVendors,
} from "./csScoring";

// 1. Warranty / TCO beats slightly lower price in weighted mode
const warrantyCase = scoreComparativeVendors(
  [
    {
      vendor_id: "vendor-a",
      quoted_total: 50000,
      meets_tech_spec: true,
      delivery_days: 7,
      warranty_months: 12,
      technical_score: 80,
    },
    {
      vendor_id: "vendor-b",
      quoted_total: 52000,
      meets_tech_spec: true,
      delivery_days: 7,
      warranty_months: 36,
      technical_score: 80,
    },
  ],
  { mode: "weighted", weights: DEFAULT_SCORING_WEIGHTS },
);

assert.equal(warrantyCase.l1VendorId, "vendor-a");
assert.equal(warrantyCase.bestValueVendorId, "vendor-b");
assert.equal(warrantyCase.recommendedDefaultVendorId, "vendor-b");
assert.equal(warrantyCase.vendors[0].vendor_id, "vendor-b");
assert.equal(warrantyCase.vendors[0].rank, 1);
assert.equal(warrantyCase.vendors[0].is_best_value, true);
assert.equal(warrantyCase.vendors[0].is_l1, false);
assert.equal(warrantyCase.vendors[1].vendor_id, "vendor-a");
assert.equal(warrantyCase.vendors[1].is_l1, true);
assert.equal(warrantyCase.vendors[1].is_best_value, false);
assert.ok(warrantyCase.vendors[0].total_score > warrantyCase.vendors[1].total_score);

// 2. Non-compliant vendor cannot be L1 or Best Value even with lowest price
const nonCompliantCase = scoreComparativeVendors(
  [
    {
      vendor_id: "cheap-bad",
      quoted_total: 30000,
      meets_tech_spec: false,
      delivery_days: 3,
      warranty_months: 36,
    },
    {
      vendor_id: "good-l1",
      quoted_total: 45000,
      meets_tech_spec: true,
      delivery_days: 7,
      warranty_months: 12,
    },
  ],
  { mode: "weighted" },
);

assert.equal(nonCompliantCase.l1VendorId, "good-l1");
assert.equal(nonCompliantCase.bestValueVendorId, "good-l1");
assert.equal(nonCompliantCase.vendors[0].vendor_id, "good-l1");
assert.equal(nonCompliantCase.vendors[0].rank, 1);
assert.equal(nonCompliantCase.vendors[1].vendor_id, "cheap-bad");
assert.equal(nonCompliantCase.vendors[1].technical_score, 0);

// 3. L1 mode keeps L1 as recommended default while still computing real scores
const l1Mode = scoreComparativeVendors(
  [
    {
      vendor_id: "vendor-a",
      quoted_total: 50000,
      meets_tech_spec: true,
      delivery_days: 7,
      warranty_months: 12,
      technical_score: 80,
    },
    {
      vendor_id: "vendor-b",
      quoted_total: 52000,
      meets_tech_spec: true,
      delivery_days: 7,
      warranty_months: 36,
      technical_score: 80,
    },
  ],
  { mode: "l1" },
);

assert.equal(l1Mode.recommendedDefaultVendorId, "vendor-a");
assert.equal(l1Mode.bestValueVendorId, "vendor-b");

// 4. Weight normalization and persisted badge derivation
const norm = normalizeScoringWeights({ price: 30, technical: 10, delivery: 5, warranty: 5 });
assert.deepEqual(norm, { price: 60, technical: 20, delivery: 10, warranty: 10 });

const badges = getLineScoreBadges([
  { vendor_id: "v1", quoted_total: 50000, total_score: 89.3, technical_score: 80 },
  { vendor_id: "v2", quoted_total: 52000, total_score: 93.7, technical_score: 80 },
]);
assert.equal(badges.l1VendorId, "v1");
assert.equal(badges.bestValueVendorId, "v2");

const autoRationale = buildBestValueRationale(
  warrantyCase.vendors,
  warrantyCase.bestValueVendorId,
  warrantyCase.l1VendorId,
);
assert.ok(autoRationale.includes("Best Value (#1)"));
assert.ok(autoRationale.includes("36 mo warranty vs 12 mo"));

// 5. PR overrun evaluation (warn + escalate >10% to Director/EVP)
const smallOverrun = evaluatePrOverrun(100000, 105000);
assert.equal(smallOverrun.hasOverrun, true);
assert.equal(smallOverrun.overrunAmount, 5000);
assert.equal(smallOverrun.overrunPct, 5);
assert.equal(smallOverrun.requiresExecutiveEscalation, false);

const largeOverrun = evaluatePrOverrun(100000, 115000);
assert.equal(largeOverrun.hasOverrun, true);
assert.equal(largeOverrun.overrunAmount, 15000);
assert.equal(largeOverrun.overrunPct, 15);
assert.equal(largeOverrun.requiresExecutiveEscalation, true);

const noOverrun = evaluatePrOverrun(100000, 98000);
assert.equal(noOverrun.hasOverrun, false);
assert.equal(noOverrun.overrunAmount, 0);

console.log("csScoring tests passed");
