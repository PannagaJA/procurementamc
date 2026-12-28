import assert from "node:assert/strict";
import { parseGeminiInvoiceJson } from "./invoiceOcr";

// 1. Valid JSON wrapped in markdown fences
const okRes = parseGeminiInvoiceJson(
  '```json\n{"invoice_number":"INV-2026-0042","invoice_date":"2026-12-20","vendor_gstin":"29abcde1234f1z5","invoice_amount":"₹19,995.00","tds_amount":0}\n```',
  "2026-12-24",
);
assert.deepEqual(okRes, {
  invoice_number: "INV-2026-0042",
  invoice_date: "2026-12-20",
  vendor_gstin: "29ABCDE1234F1Z5",
  invoice_amount: 19995,
  tds_amount: 0,
});

// 2. Rejects invalid GSTIN & future date, keeps valid invoice_number & amount
const partial = parseGeminiInvoiceJson(
  JSON.stringify({
    invoice_number: "BILL-101",
    invoice_date: "2026-12-30",
    vendor_gstin: "INVALID",
    invoice_amount: 8000,
    tds_amount: null,
  }),
  "2026-12-24",
);
assert.deepEqual(partial, {
  invoice_number: "BILL-101",
  invoice_date: null,
  vendor_gstin: null,
  invoice_amount: 8000,
  tds_amount: null,
});

// 3. Normalizes DD/MM/YYYY date from handwritten Indian bills
const dmyRes = parseGeminiInvoiceJson(
  JSON.stringify({
    invoice_number: "INV-2026-1008",
    invoice_date: "24/12/2026",
    vendor_gstin: "29ABCDE1234F1Z5",
    invoice_amount: 19995,
  }),
  "2026-12-24",
);
assert.equal(dmyRes?.invoice_date, "2026-12-24");

// 4. Malformed JSON returns null safely
assert.equal(parseGeminiInvoiceJson("not json"), null);

console.log("invoiceOcr tests passed");
