import assert from "node:assert/strict";
import {
  consumeRateLimit,
  checkUserRateLimit,
  checkEmailRateLimits,
  isSameOriginRequest,
  resetRateLimitsForTest,
} from "./rateLimit";

// 1. Sliding window allow + block + recovery
resetRateLimitsForTest();
const t0 = 1_000_000;
assert.equal(consumeRateLimit("k1", 3, 60_000, t0).allowed, true);
assert.equal(consumeRateLimit("k1", 3, 60_000, t0 + 100).allowed, true);
assert.equal(consumeRateLimit("k1", 3, 60_000, t0 + 200).allowed, true);

const blocked = consumeRateLimit("k1", 3, 60_000, t0 + 300);
assert.equal(blocked.allowed, false);
assert.equal(blocked.remaining, 0);
assert.ok(blocked.retryAfterSeconds > 0);

const afterWindow = consumeRateLimit("k1", 3, 60_000, t0 + 60_001);
assert.equal(afterWindow.allowed, true);

// 2. Per-user rate limit isolation
resetRateLimitsForTest();
const t1 = 2_000_000;
assert.deepEqual(checkUserRateLimit("submitInvoice", "u1", 2, 60_000, t1), { ok: true });
assert.deepEqual(checkUserRateLimit("submitInvoice", "u1", 2, 60_000, t1 + 10), { ok: true });
const third = checkUserRateLimit("submitInvoice", "u1", 2, 60_000, t1 + 20);
assert.equal(third.ok, false);
if (!third.ok) {
  assert.equal(third.code, "rate_limited");
  assert.ok(third.error.includes("Too many requests"));
}
assert.deepEqual(checkUserRateLimit("submitInvoice", "u2", 2, 60_000, t1 + 20), { ok: true });

// 3. Per-recipient email cap (5 per 10 min)
resetRateLimitsForTest();
const t2 = 3_000_000;
for (let i = 0; i < 5; i++) {
  assert.deepEqual(checkEmailRateLimits(["vendor@example.com"], t2 + i * 1000), { ok: true });
}
const sixth = checkEmailRateLimits(["Vendor@Example.com"], t2 + 6000);
assert.equal(sixth.ok, false);
if (!sixth.ok) {
  assert.ok(sixth.error.includes("vendor@example.com"));
}
assert.deepEqual(checkEmailRateLimits(["other@example.com"], t2 + 6000), { ok: true });

// 4. Cross-site & Origin checks
const crossSite = new Request("https://app.example.com/_serverFn/foo", {
  method: "POST",
  headers: {
    host: "app.example.com",
    origin: "https://evil.com",
    "sec-fetch-site": "cross-site",
  },
});
assert.equal(isSameOriginRequest(crossSite), false);

const mismatchedOrigin = new Request("https://app.example.com/_serverFn/foo", {
  method: "POST",
  headers: {
    host: "app.example.com",
    origin: "https://attacker.test",
  },
});
assert.equal(isSameOriginRequest(mismatchedOrigin), false);

const sameOrigin = new Request("https://app.example.com/_serverFn/foo", {
  method: "POST",
  headers: {
    host: "app.example.com",
    origin: "https://app.example.com",
    "sec-fetch-site": "same-origin",
  },
});
assert.equal(isSameOriginRequest(sameOrigin), true);

console.log("rateLimit.test.ts: all assertions passed");
