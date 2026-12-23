/**
 * Pure validation & calculation helpers for Vendor Invoice Submission (SOP §8.7).
 * Shared between client UI (InvoiceManagement.tsx) and server (invoice.functions.ts).
 */

export const MAX_INVOICE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_INVOICE_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export type InvoiceValidationInput = {
  invoiceNumber: string;
  invoiceDate: string;
  vendorGstin: string;
  invoiceAmount: number;
  tdsAmount?: number;
  advanceAdjusted?: number;
  invoiceCopyUrl?: string | null;
  requireAttachment?: boolean;
  todayIso?: string;
};

export type InvoiceValidationResult =
  | {
      ok: true;
      gstin: string;
      invoiceDate: string;
      tdsAmount: number;
      advanceAdjusted: number;
      netPayable: number;
    }
  | {
      ok: false;
      error: string;
      code: string;
    };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function validateInvoiceFileMeta(file: {
  size: number;
  type?: string;
  name?: string;
}): { ok: true } | { ok: false; error: string } {
  const mime = String(file.type || "").toLowerCase();
  const ext = String(file.name || "")
    .toLowerCase()
    .split(".")
    .pop();
  const allowedExt = ["pdf", "jpg", "jpeg", "png", "webp"];
  const isValidType =
    (ALLOWED_INVOICE_MIME_TYPES as readonly string[]).includes(mime) ||
    (!mime && !!ext && allowedExt.includes(ext));

  if (!isValidType) {
    return {
      ok: false,
      error: "Only PDF, JPG, PNG, or WEBP tax invoice files are allowed.",
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: "Selected invoice file is empty." };
  }
  if (file.size > MAX_INVOICE_FILE_BYTES) {
    return {
      ok: false,
      error: "Tax invoice file exceeds the 5 MB maximum size limit.",
    };
  }
  return { ok: true };
}

export function validateInvoiceSubmission(input: InvoiceValidationInput): InvoiceValidationResult {
  if (!String(input.invoiceNumber || "").trim()) {
    return { ok: false, error: "Enter the vendor invoice number.", code: "invalid_input" };
  }

  const invoiceDate = String(input.invoiceDate || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) {
    return { ok: false, error: "Select a valid invoice date.", code: "invalid_invoice_date" };
  }
  const parsedDate = new Date(`${invoiceDate}T00:00:00Z`);
  if (Number.isNaN(parsedDate.getTime())) {
    return { ok: false, error: "Select a valid invoice date.", code: "invalid_invoice_date" };
  }
  const todayStr = input.todayIso || new Date().toISOString().slice(0, 10);
  if (invoiceDate > todayStr) {
    return {
      ok: false,
      error: "Invoice date cannot be in the future.",
      code: "future_invoice_date",
    };
  }

  const gstin = String(input.vendorGstin || "")
    .trim()
    .toUpperCase();
  if (!GSTIN_REGEX.test(gstin)) {
    return {
      ok: false,
      error: "Enter a valid 15-character Vendor GSTIN (e.g. 29ABCDE1234F1Z5).",
      code: "invalid_gstin",
    };
  }

  const amount = Number(input.invoiceAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      ok: false,
      error: "Claimed invoice amount must be greater than zero.",
      code: "invalid_invoice_amount",
    };
  }

  const tdsAmount = round2(Number(input.tdsAmount ?? 0));
  const advanceAdjusted = round2(Number(input.advanceAdjusted ?? 0));
  if (!Number.isFinite(tdsAmount) || tdsAmount < 0) {
    return { ok: false, error: "TDS deduction cannot be negative.", code: "invalid_tds" };
  }
  if (!Number.isFinite(advanceAdjusted) || advanceAdjusted < 0) {
    return {
      ok: false,
      error: "Advance adjustment cannot be negative.",
      code: "invalid_advance",
    };
  }
  if (tdsAmount + advanceAdjusted > amount + 0.01) {
    return {
      ok: false,
      error: "TDS + Advance deductions cannot exceed the claimed invoice amount.",
      code: "deductions_exceed_invoice",
    };
  }

  if (input.requireAttachment && !String(input.invoiceCopyUrl || "").trim()) {
    return {
      ok: false,
      error: "Upload the vendor's tax invoice copy (PDF or image, max 5 MB).",
      code: "invoice_copy_required",
    };
  }

  const netPayable = Math.max(0, round2(amount - tdsAmount - advanceAdjusted));
  return {
    ok: true,
    gstin,
    invoiceDate,
    tdsAmount,
    advanceAdjusted,
    netPayable,
  };
}
