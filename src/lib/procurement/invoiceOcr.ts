import { GSTIN_REGEX } from "./invoiceValidation";

export type ExtractedInvoiceFields = {
  invoice_number: string | null;
  invoice_date: string | null;
  vendor_gstin: string | null;
  invoice_amount: number | null;
  tds_amount: number | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Normalize and validate structured JSON returned by Gemini Vision OCR
 * so malformed dates, GSTINs, or negative amounts never pollute form state.
 */
export function parseGeminiInvoiceJson(rawText: string, todayIso?: string): ExtractedInvoiceFields | null {
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!cleaned) return null;

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  const invNoRaw = typeof parsed.invoice_number === "string" ? parsed.invoice_number.trim() : "";
  const invoice_number = invNoRaw ? invNoRaw.slice(0, 64) : null;

  let invoice_date: string | null = null;
  if (typeof parsed.invoice_date === "string") {
    let d = parsed.invoice_date.trim();
    // Normalize DD/MM/YYYY or DD-MM-YYYY to YYYY-MM-DD
    const dmy = d.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
    if (dmy) {
      d = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    }
    const today = todayIso || new Date().toISOString().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T00:00:00Z`).getTime()) && d <= today) {
      invoice_date = d;
    }
  }

  let vendor_gstin: string | null = null;
  if (typeof parsed.vendor_gstin === "string") {
    const g = parsed.vendor_gstin.trim().toUpperCase().replace(/\s+/g, "");
    if (GSTIN_REGEX.test(g)) {
      vendor_gstin = g;
    }
  }

  let invoice_amount: number | null = null;
  if (parsed.invoice_amount !== null && parsed.invoice_amount !== undefined && parsed.invoice_amount !== "") {
    const num = Number(String(parsed.invoice_amount).replace(/[^0-9.]/g, ""));
    if (Number.isFinite(num) && num > 0) {
      invoice_amount = round2(num);
    }
  }

  let tds_amount: number | null = null;
  if (parsed.tds_amount !== null && parsed.tds_amount !== undefined && parsed.tds_amount !== "") {
    const num = Number(String(parsed.tds_amount).replace(/[^0-9.]/g, ""));
    if (Number.isFinite(num) && num >= 0) {
      tds_amount = round2(num);
    }
  }

  if (!invoice_number && !invoice_date && !vendor_gstin && invoice_amount === null && tds_amount === null) {
    return null;
  }

  return {
    invoice_number,
    invoice_date,
    vendor_gstin,
    invoice_amount,
    tds_amount,
  };
}
