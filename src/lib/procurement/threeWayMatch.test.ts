import assert from "node:assert/strict";
import {
  evaluateThreeWayMatch,
  extractAdvanceLimit,
  isOrderSettled,
} from "./threeWayMatch";

// 1. Parse advance terms
const terms = extractAdvanceLimit("30% Advance, 70% on delivery and inspection", 100000);
assert.equal(terms.advancePercent, 30);
assert.equal(terms.advanceCap, 30000);

// 2. Pre-GRN advance passes when within PO advance cap
const advMatch = evaluateThreeWayMatch(
  {
    poTotal: 100000,
    acceptedGrnTotal: 0,
    otherInvoiced: 0,
    serviceException: false,
    isAdvance: true,
    advanceCap: 30000,
    advanceAlreadyInvoiced: 0,
  },
  30000,
);
assert.equal(advMatch.matchStatus, "matched");

// 3. Advance above PO advance cap goes on hold
const advOver = evaluateThreeWayMatch(
  {
    poTotal: 100000,
    acceptedGrnTotal: 0,
    otherInvoiced: 0,
    serviceException: false,
    isAdvance: true,
    advanceCap: 30000,
    advanceAlreadyInvoiced: 0,
  },
  40000,
);
assert.equal(advOver.matchStatus, "on_hold");
assert.equal(advOver.holdCode, "exceeds_advance");

// 4. Final invoice after GRN with ₹30,000 advance adjusted passes cleanly (30k + 70k = 100k)
const finalMatch = evaluateThreeWayMatch(
  {
    poTotal: 100000,
    acceptedGrnTotal: 100000,
    otherInvoiced: 30000,
    serviceException: false,
    isAdvance: false,
    advanceAdjusted: 30000,
  },
  100000,
);
assert.equal(finalMatch.matchStatus, "matched");

// 5. Settlement check: 30k advance + 70k final net = 100k -> settled!
assert.equal(
  isOrderSettled(100000, [
    { invoice_amount: 30000, approved_amount: 30000, match_status: "paid" },
    { invoice_amount: 100000, approved_amount: 70000, match_status: "paid" },
  ]),
  true,
);

console.log("threeWayMatch tests passed");
