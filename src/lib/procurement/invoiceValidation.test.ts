import assert from "node:assert/strict";
import {
  MAX_INVOICE_FILE_BYTES,
  validateInvoiceFileMeta,
  validateInvoiceSubmission,
} from "./invoiceValidation";

// 1. Valid invoice with TDS and Advance deduction
const valid = validateInvoiceSubmission({
  invoiceNumber: "INV-2026-0042",
  invoiceDate: "2026-12-20",
  vendorGstin: "29abcde1234f1z5",
  invoiceAmount: 19995,
  tdsAmount: 399.9,
  advanceAdjusted: 5000,
  invoiceCopyUrl: "https://example.com/inv.pdf",
  requireAttachment: true,
  todayIso: "2026-12-23",
});
assert.equal(valid.ok, true);
if (valid.ok) {
  assert.equal(valid.gstin, "29ABCDE1234F1Z5");
  assert.equal(valid.netPayable, 14595.1);
}

// 2. Future invoice date blocked
const future = validateInvoiceSubmission({
  invoiceNumber: "INV-2026-0043",
  invoiceDate: "2026-12-25",
  vendorGstin: "29ABCDE1234F1Z5",
  invoiceAmount: 1000,
  todayIso: "2026-12-23",
});
assert.equal(future.ok, false);
if (!future.ok) assert.equal(future.code, "future_invoice_date");

// 3. Invalid GSTIN blocked
const badGstin = validateInvoiceSubmission({
  invoiceNumber: "INV-2026-0044",
  invoiceDate: "2026-12-20",
  vendorGstin: "INVALIDGST",
  invoiceAmount: 1000,
  todayIso: "2026-12-23",
});
assert.equal(badGstin.ok, false);
if (!badGstin.ok) assert.equal(badGstin.code, "invalid_gstin");

// 4. Deductions > invoice amount blocked
const badDed = validateInvoiceSubmission({
  invoiceNumber: "INV-2026-0045",
  invoiceDate: "2026-12-20",
  vendorGstin: "29ABCDE1234F1Z5",
  invoiceAmount: 1000,
  tdsAmount: 600,
  advanceAdjusted: 500,
  todayIso: "2026-12-23",
});
assert.equal(badDed.ok, false);
if (!badDed.ok) assert.equal(badDed.code, "deductions_exceed_invoice");

// 5. Missing attachment when required
const noFile = validateInvoiceSubmission({
  invoiceNumber: "INV-2026-0046",
  invoiceDate: "2026-12-20",
  vendorGstin: "29ABCDE1234F1Z5",
  invoiceAmount: 1000,
  requireAttachment: true,
  todayIso: "2026-12-23",
});
assert.equal(noFile.ok, false);
if (!noFile.ok) assert.equal(noFile.code, "invoice_copy_required");

// 6. File size & type checks (max 5 MB)
assert.equal(
  validateInvoiceFileMeta({ size: 1024 * 1024, type: "application/pdf", name: "bill.pdf" }).ok,
  true,
);
assert.equal(
  validateInvoiceFileMeta({
    size: MAX_INVOICE_FILE_BYTES + 1,
    type: "application/pdf",
    name: "big.pdf",
  }).ok,
  false,
);
assert.equal(
  validateInvoiceFileMeta({ size: 1000, type: "text/plain", name: "notes.txt" }).ok,
  false,
);

console.log("invoiceValidation tests passed");
