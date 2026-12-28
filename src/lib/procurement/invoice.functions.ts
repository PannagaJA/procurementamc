/**
 * Invoice & Payment Functions with Three-Way Match Engine (SOP §8.7).
 *
 * Enforces server-side gates:
 * - Duplicate invoice number check against the same vendor.
 * - Three-Way Match (PO ↔ GRN ↔ Invoice amount agreement).
 * - Service PO exception with completion certificate in lieu of GRN (§I2).
 * - Invoice approval strictly BLOCKED unless match_status = 'matched'.
 * - Payment recording strictly BLOCKED unless invoice is 'approved'.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  evaluateThreeWayMatch,
  extractAdvanceLimit,
  normalizeInvoiceNumber,
  deviationEligible,
  validateDeductions,
  DEFAULT_MATCH_TOLERANCE,
  LIVE_INVOICE_STATUSES,
  SERVICE_CATEGORIES,
  type Deduction,
  type MatchContext,
  type MatchTolerance,
} from "@/lib/procurement/threeWayMatch";
import {
  ALLOWED_INVOICE_MIME_TYPES,
  MAX_INVOICE_FILE_BYTES,
  validateInvoiceSubmission,
} from "@/lib/procurement/invoiceValidation";
import {
  parseGeminiInvoiceJson,
  type ExtractedInvoiceFields,
} from "@/lib/procurement/invoiceOcr";

export { evaluateThreeWayMatch, normalizeInvoiceNumber };

export type SubmitInvoiceInput = {
  po_id: string;
  vendor_id?: string | null;
  grn_id?: string | null;
  invoice_number: string;
  invoice_date?: string | null;
  invoice_amount: number;
  tds_amount?: number;
  advance_adjusted?: number;
  is_advance?: boolean;
  invoice_copy_url?: string | null;
  gst_details_json?: any;
  is_service_po?: boolean;
  service_completion_cert_url?: string | null;
  /** Revised invoice: the original (returned) invoice it replaces. */
  revision_of?: string | null;
};

export type UploadInvoiceDocumentInput = {
  fileName: string;
  mimeType: string;
  base64Data: string;
};

export const uploadInvoiceDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: UploadInvoiceDocumentInput) => input)
  .handler(async ({ data, context }) => {
    const held = await callerRoles(context);
    if (
      ![
        "admin",
        "finance",
        "director_admin_finance",
        "procurement_officer",
        "procurement_executive",
      ].some((r) => held.includes(r))
    ) {
      return { ok: false as const, error: "Not authorized to upload invoice documents." };
    }

    const { checkUserRateLimit } = await import("@/server/security/rateLimit");
    const rl = checkUserRateLimit("uploadInvoiceDocument", context.userId, 10, 60_000);
    if (!rl.ok) {
      return { ok: false as const, error: rl.error };
    }

    const mime = String(data.mimeType || "").toLowerCase();
    if (!(ALLOWED_INVOICE_MIME_TYPES as readonly string[]).includes(mime)) {
      return {
        ok: false as const,
        error: "Only PDF, JPG, PNG, or WEBP tax invoice files are allowed.",
      };
    }

    const cleanBase64 = String(data.base64Data || "").replace(/^data:[^;]+;base64,/, "");
    const buffer = Buffer.from(cleanBase64, "base64");
    if (!buffer.length) {
      return { ok: false as const, error: "Uploaded invoice file is empty." };
    }
    if (buffer.length > MAX_INVOICE_FILE_BYTES) {
      return { ok: false as const, error: "Tax invoice file exceeds the 5 MB limit." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const bucket = "invoice-documents";
    const { data: existingBucket } = await supabaseAdmin.storage.getBucket(bucket);
    if (!existingBucket) {
      await supabaseAdmin.storage.createBucket(bucket, {
        public: true,
        fileSizeLimit: MAX_INVOICE_FILE_BYTES,
        allowedMimeTypes: [...ALLOWED_INVOICE_MIME_TYPES],
      });
    }

    const safeName = String(data.fileName || "invoice")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(-80);
    const path = `invoices/${context.userId}/${Date.now()}-${safeName}`;
    const { error: upErr } = await supabaseAdmin.storage.from(bucket).upload(path, buffer, {
      contentType: mime,
      upsert: false,
    });
    if (upErr) {
      return { ok: false as const, error: `Failed to upload invoice copy: ${upErr.message}` };
    }
    const { data: urlData } = supabaseAdmin.storage.from(bucket).getPublicUrl(path);
    const ocr = await extractInvoiceWithGemini(cleanBase64, mime);
    return {
      ok: true as const,
      url: urlData.publicUrl,
      extracted: ocr.extracted,
      ocrStatus: ocr.ocrStatus,
    };
  });

async function extractInvoiceWithGemini(
  cleanBase64: string,
  mimeType: string,
): Promise<{
  extracted: ExtractedInvoiceFields | null;
  ocrStatus: "extracted" | "unavailable" | "failed";
}> {
  let apiKey = process.env.GEMINI_API_KEY?.trim();
  // In local dev, prefer the latest .env value on disk so editing .env works without a restart
  if (process.env.NODE_ENV !== "production") {
    try {
      const fs = await import("node:fs");
      const envRaw = fs.readFileSync(".env", "utf8");
      const match = envRaw.match(/^GEMINI_API_KEY=(.+)$/m);
      if (match) apiKey = match[1].trim().replace(/^["']|["']$/g, "");
    } catch {
      // ignore if .env is not present
    }
  }
  if (!apiKey) {
    return { extracted: null, ocrStatus: "unavailable" };
  }

  const primary = process.env.GEMINI_OCR_MODEL?.trim() || "gemini-3.5-flash-lite";
  const models = [primary, "gemini-flash-latest"].filter((m, i, arr) => arr.indexOf(m) === i);

  const prompt =
    "Extract fields from this vendor tax invoice. Return ONLY a JSON object with keys: " +
    'invoice_number (string or null), invoice_date (YYYY-MM-DD or null), vendor_gstin (15-char Indian GSTIN or null), invoice_amount (grand total payable number including GST, or null), tds_amount (TDS number if explicitly shown, else null).';

  for (const model of models) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  { inline_data: { mime_type: mimeType, data: cleanBase64 } },
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              responseMimeType: "application/json",
            },
          }),
        },
      );
      if (!resp.ok) continue;
      const json: any = await resp.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const extracted = parseGeminiInvoiceJson(text);
      if (extracted) {
        return { extracted, ocrStatus: "extracted" };
      }
    } catch {
      // try fallback model
    }
  }
  return { extracted: null, ocrStatus: "failed" };
}

export type ApproveInvoiceInput = {
  invoice_id: string;
  remarks?: string | null;
};

export type RecordPaymentInput = {
  invoice_id: string;
  amount: number;
  payment_mode?: "bank_transfer" | "neft" | "rtgs" | "cheque" | "upi";
  payment_terms_ref?: string | null;
  external_ref?: string | null;
  remarks?: string | null;
};

/** What an invoice actually commits: the approved (post-deduction) amount, else the invoice amount. */
const committed = (i: { approved_amount?: unknown; invoice_amount?: unknown }) =>
  Number(i.approved_amount ?? i.invoice_amount ?? 0);

/** Audit trail for SOP §8.7 "reasons for hold and resolution shall be documented". */
async function logEvent(
  admin: any,
  invoiceId: string,
  action: string,
  e: {
    from?: string | null;
    to?: string | null;
    amount?: number | null;
    notes?: string | null;
    actor?: string | null;
  },
) {
  await admin.from("invoice_events").insert({
    invoice_id: invoiceId,
    action,
    from_status: e.from ?? null,
    to_status: e.to ?? null,
    amount: e.amount ?? null,
    notes: e.notes ?? null,
    actor_id: e.actor ?? null,
  });
}

/** EVP deviation tolerance, stored as data in procurement_config.match_tolerance. */
async function loadTolerance(admin: any): Promise<MatchTolerance> {
  const { data } = await admin
    .from("procurement_config")
    .select("value")
    .eq("key", "match_tolerance")
    .maybeSingle();
  try {
    const t = JSON.parse(data?.value ?? "null");
    return {
      abs: Number(t?.abs ?? DEFAULT_MATCH_TOLERANCE.abs),
      pct: Number(t?.pct ?? DEFAULT_MATCH_TOLERANCE.pct),
    };
  } catch {
    return DEFAULT_MATCH_TOLERANCE;
  }
}

const FINANCE_ROLES = ["admin", "finance", "director_admin_finance"];

/**
 * Separation of duties (§8.7): whoever received the goods doesn't approve the invoice.
 * Finance may approve an invoice they entered themselves (product owner, 2026-10-22).
 */
async function approverConflict(
  admin: any,
  inv: { po_id: string },
  userId: string,
): Promise<string | null> {
  const { data: receipts } = await admin
    .from("grns")
    .select("id")
    .eq("po_id", inv.po_id)
    .eq("prepared_by", userId)
    .limit(1);
  if ((receipts ?? []).length) {
    return "You received these goods, so someone else must approve the invoice.";
  }

  const { data: po } = await admin
    .from("purchase_orders")
    .select("created_by")
    .eq("id", inv.po_id)
    .maybeSingle();

  if (po?.created_by && po.created_by === userId) {
    return "You created this purchase order, so someone else must approve the invoice.";
  }

  return null;
}
const RESOLVER_ROLES = [...FINANCE_ROLES, "procurement_officer"];

async function callerRoles(context: any): Promise<string[]> {
  const { getCallerRoles } = await import("@/server/procurement/roles");
  return (await getCallerRoles(context.supabase as any, context.userId)).map((r) => r.role);
}

/** Loads PO total, accepted GRN value and other live invoices for a PO (service-role client). */
async function loadMatchContext(
  admin: any,
  poId: string,
  opts: {
    excludeInvoiceId?: string;
    isServicePo?: boolean;
    serviceCertUrl?: string | null;
    isAdvance?: boolean;
    advanceAdjusted?: number;
  },
): Promise<MatchContext & { poNumber: string; vendorId: string; poStatus?: string; isServiceCategory: boolean }> {
  const [{ data: po }, { data: grns }, { data: invoices }] = await Promise.all([
    admin
      .from("purchase_orders")
      .select("id, po_number, vendor_id, total_value, status, payment_terms, purchase_requisitions (category)")
      .eq("id", poId)
      .single(),
    admin.from("grns").select("accepted_value, status").eq("po_id", poId),
    admin
      .from("invoices")
      .select("id, invoice_amount, approved_amount, match_status, gst_details_json")
      .eq("po_id", poId),
  ]);
  const isServiceCategory = SERVICE_CATEGORIES.includes(po?.purchase_requisitions?.category);
  const poTotal = Number(po?.total_value || 0);
  const { advanceCap } = extractAdvanceLimit(po?.payment_terms, poTotal);
  const liveOthers = (invoices ?? []).filter(
    (i: any) =>
      i.id !== opts.excludeInvoiceId && LIVE_INVOICE_STATUSES.includes(i.match_status),
  );
  const advanceAlreadyInvoiced = liveOthers
    .filter((i: any) => i.gst_details_json?.is_advance === true)
    .reduce((s: number, i: any) => s + committed(i), 0);
  return {
    poNumber: po?.po_number,
    vendorId: po?.vendor_id,
    poStatus: po?.status,
    isServiceCategory,
    poTotal,
    acceptedGrnTotal: (grns ?? [])
      .filter((g: any) => g.status === "accepted" || g.status === "partially_accepted")
      .reduce((s: number, g: any) => s + Number(g.accepted_value || 0), 0),
    otherInvoiced: liveOthers.reduce((s: number, i: any) => s + committed(i), 0),
    serviceException: !!(isServiceCategory && opts.isServicePo && opts.serviceCertUrl?.trim()),
    isAdvance: !!opts.isAdvance,
    advanceCap,
    advanceAlreadyInvoiced,
    advanceAdjusted: Number(opts.advanceAdjusted || 0),
  };
}

export const submitInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: SubmitInvoiceInput) => input)
  .handler(async ({ data, context }) => {
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const held = (await getCallerRoles(context.supabase as any, context.userId)).map((r) => r.role);
    if (
      ![
        "admin",
        "finance",
        "director_admin_finance",
        "procurement_officer",
        "procurement_executive",
      ].some((r) => held.includes(r))
    ) {
      return {
        ok: false as const,
        error: "Only Finance or the procurement team can submit invoices.",
        code: "forbidden",
      };
    }

    const { checkUserRateLimit } = await import("@/server/security/rateLimit");
    const rl = checkUserRateLimit("submitInvoice", context.userId, 15, 60_000);
    if (!rl.ok) {
      return { ok: false as const, error: rl.error, code: rl.code };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const invoiceNumber = normalizeInvoiceNumber(data.invoice_number);
    const validation = validateInvoiceSubmission({
      invoiceNumber,
      invoiceDate: data.invoice_date || new Date().toISOString().slice(0, 10),
      vendorGstin: data.gst_details_json?.gstin || "",
      invoiceAmount: Number(data.invoice_amount),
      tdsAmount: Number(data.tds_amount ?? 0),
      advanceAdjusted: Number(data.advance_adjusted ?? 0),
      invoiceCopyUrl: data.invoice_copy_url ?? data.gst_details_json?.invoice_copy_url ?? null,
      requireAttachment: !data.revision_of,
    });
    if (!validation.ok) {
      return { ok: false as const, error: validation.error, code: validation.code };
    }
    const amountNum = Number(data.invoice_amount);

    // A revised invoice replaces one that was returned to the vendor (SOP §8.7).
    if (data.revision_of) {
      const { data: original } = await supabaseAdmin
        .from("invoices")
        .select("id, po_id, match_status, invoice_number")
        .eq("id", data.revision_of)
        .maybeSingle();
      if (!original || original.po_id !== data.po_id) {
        return {
          ok: false as const,
          error: "The original invoice wasn't found on this PO.",
          code: "revision_not_found",
        };
      }
      if (original.match_status !== "returned") {
        return {
          ok: false as const,
          error: `Invoice "${original.invoice_number}" hasn't been returned to the vendor, so it can't be revised.`,
          code: "revision_not_returned",
        };
      }
    }

    const ctx = await loadMatchContext(supabaseAdmin, data.po_id, {
      isServicePo: data.is_service_po,
      serviceCertUrl: data.service_completion_cert_url,
      isAdvance: !!data.is_advance,
      advanceAdjusted: data.is_advance ? 0 : validation.advanceAdjusted,
    });
    if (!ctx.poNumber)
      return { ok: false as const, error: "Purchase Order not found", code: "po_not_found" };

    if (data.is_advance && (ctx.advanceCap ?? 0) <= 0) {
      return {
        ok: false as const,
        error: `${ctx.poNumber} does not specify advance payment terms (e.g. "30% Advance").`,
        code: "no_advance_terms",
      };
    }
    if (!data.is_advance && validation.advanceAdjusted > (ctx.advanceAlreadyInvoiced ?? 0) + 0.01) {
      return {
        ok: false as const,
        error: `Advance adjusted (₹${validation.advanceAdjusted.toLocaleString("en-IN")}) exceeds the advance paid/invoiced on ${ctx.poNumber} (₹${Number(ctx.advanceAlreadyInvoiced || 0).toLocaleString("en-IN")}).`,
        code: "invalid_advance_adjustment",
      };
    }

    if (ctx.poStatus === "closed" || ctx.poStatus === "cancelled") {
      return {
        ok: false as const,
        error: `Invoices cannot be submitted for a ${ctx.poStatus} purchase order (${ctx.poNumber}).`,
        code: "po_closed",
      };
    }
    if (data.is_service_po && !ctx.isServiceCategory) {
      return {
        ok: false as const,
        error: `${ctx.poNumber} is not a services order, so a completion certificate can't replace the goods receipt.`,
        code: "not_service_po",
      };
    }

    // Duplicate invoice number for this vendor (ignoring case and invisible characters).
    const { data: vendorInvoices } = await supabaseAdmin
      .from("invoices")
      .select("invoice_number")
      .eq("vendor_id", ctx.vendorId);
    if (
      (vendorInvoices ?? []).some(
        (i: any) => normalizeInvoiceNumber(i.invoice_number) === invoiceNumber,
      )
    ) {
      return {
        ok: false as const,
        error: `Invoice "${invoiceNumber}" has already been submitted for this vendor.`,
        code: "duplicate_invoice_number",
      };
    }

    const { matchStatus, holdReason, holdCode } = evaluateThreeWayMatch(ctx, data.invoice_amount);

    // Link the most recent accepted GRN for reference (the match itself is cumulative).
    let grnId = data.grn_id ?? null;
    if (!grnId && !ctx.serviceException) {
      const { data: latest } = await supabaseAdmin
        .from("grns")
        .select("id")
        .eq("po_id", data.po_id)
        .in("status", ["accepted", "partially_accepted"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      grnId = latest?.id ?? null;
    }

    const deductions: Deduction[] = [];
    if (validation.tdsAmount > 0) {
      deductions.push({ reason: "TDS Deduction", amount: validation.tdsAmount });
    }
    if (validation.advanceAdjusted > 0) {
      deductions.push({ reason: "Advance Adjusted", amount: validation.advanceAdjusted });
    }

    const { data: invoice, error: insErr } = await supabaseAdmin
      .from("invoices")
      .insert({
        po_id: data.po_id,
        vendor_id: ctx.vendorId,
        grn_id: grnId,
        invoice_number: invoiceNumber,
        invoice_amount: Number(data.invoice_amount) || 0,
        approved_amount:
          !data.is_advance && (validation.advanceAdjusted > 0 || validation.tdsAmount > 0)
            ? validation.netPayable
            : null,
        deductions_json: deductions,
        gst_details_json: {
          ...(data.gst_details_json ?? {}),
          gstin: validation.gstin,
          invoice_date: validation.invoiceDate,
          is_advance: !!data.is_advance,
          tds_amount: data.is_advance ? 0 : validation.tdsAmount,
          advance_adjusted: data.is_advance ? 0 : validation.advanceAdjusted,
          net_payable: data.is_advance ? Number(data.invoice_amount) || 0 : validation.netPayable,
          invoice_copy_url:
            data.invoice_copy_url ?? data.gst_details_json?.invoice_copy_url ?? null,
        },
        is_duplicate_check_passed: true,
        match_status: matchStatus,
        hold_reason: holdReason,
        hold_code: holdCode,
        held_at: matchStatus === "on_hold" ? new Date().toISOString() : null,
        revision_of: data.revision_of ?? null,
        is_service_po: ctx.serviceException,
        service_completion_cert_url: data.service_completion_cert_url ?? null,
        submitted_by: context.userId,
      })
      .select("*")
      .single();

    if (insErr) return { ok: false as const, error: insErr.message, code: "insert_invoice_failed" };

    await logEvent(supabaseAdmin, invoice.id, data.revision_of ? "revised" : "submitted", {
      to: matchStatus,
      amount: Number(data.invoice_amount) || 0,
      notes: holdReason,
      actor: context.userId,
    });
    if (data.revision_of) {
      await logEvent(supabaseAdmin, data.revision_of, "superseded", {
        from: "returned",
        to: "returned",
        notes: `Replaced by revised invoice ${invoiceNumber}.`,
        actor: context.userId,
      });
    }

    return { ok: true as const, invoice, matchStatus, holdReason };
  });

export const runThreeWayMatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { invoice_id: string }) => input)
  .handler(async ({ data, context }) => {
    const held = await callerRoles(context);
    if (!RESOLVER_ROLES.some((r) => held.includes(r)))
      return {
        ok: false as const,
        error: "Only Finance or the procurement team can re-check a match.",
      };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inv } = await supabaseAdmin
      .from("invoices")
      .select(
        "id, po_id, invoice_amount, match_status, held_at, is_service_po, service_completion_cert_url, gst_details_json",
      )
      .eq("id", data.invoice_id)
      .single();
    if (!inv) return { ok: false as const, error: "Invoice not found" };
    if (!["pending", "matched", "on_hold"].includes(inv.match_status)) {
      return {
        ok: false as const,
        error: `This invoice is already ${inv.match_status}; it can't be re-matched.`,
      };
    }

    const ctx = await loadMatchContext(supabaseAdmin, inv.po_id, {
      excludeInvoiceId: inv.id,
      isServicePo: inv.is_service_po,
      serviceCertUrl: inv.service_completion_cert_url,
      isAdvance: !!(inv.gst_details_json as any)?.is_advance,
      advanceAdjusted: Number((inv.gst_details_json as any)?.advance_adjusted || 0),
    });
    const { matchStatus, holdReason, holdCode } = evaluateThreeWayMatch(ctx, inv.invoice_amount);

    const { error: upErr } = await supabaseAdmin
      .from("invoices")
      .update({
        match_status: matchStatus,
        hold_reason: holdReason,
        hold_code: holdCode,
        held_at: matchStatus === "on_hold" ? (inv.held_at ?? new Date().toISOString()) : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", inv.id);
    if (upErr) return { ok: false as const, error: upErr.message };
    await logEvent(supabaseAdmin, inv.id, "rechecked", {
      from: inv.match_status,
      to: matchStatus,
      notes: holdReason ?? "Matched on re-check.",
      actor: context.userId,
    });

    return { ok: true as const, matchStatus, holdReason };
  });

export const approveInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: ApproveInvoiceInput) => input)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const { ForbiddenError } = await import("@/server/procurement/errors");

    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (
      !held.includes("admin") &&
      !held.includes("director_admin_finance") &&
      !held.includes("finance")
    ) {
      throw new ForbiddenError(
        `Invoice approval requires Finance or Director (Admin & Finance) authorization. You hold: ${held.join(", ") || "none"}.`,
      );
    }

    const { checkUserRateLimit } = await import("@/server/security/rateLimit");
    const rl = checkUserRateLimit("approveInvoice", context.userId, 15, 60_000);
    if (!rl.ok) throw new Error(rl.error);

    const { data: inv, error: invErr } = await db
      .from("invoices")
      .select(
        "id, po_id, invoice_number, match_status, hold_reason, invoice_amount, is_service_po, service_completion_cert_url, deviation_status, submitted_by, gst_details_json",
      )
      .eq("id", data.invoice_id)
      .single();

    if (invErr || !inv) return { ok: false as const, error: "Invoice not found" };
    {
      const { supabaseAdmin: sodDb } = await import("@/integrations/supabase/client.server");
      const conflict = await approverConflict(sodDb, inv, context.userId);
      if (conflict) return { ok: false as const, error: conflict, code: "separation_of_duties" };
    }

    if (inv.match_status !== "matched") {
      return {
        ok: false as const,
        error:
          `Invoice "${inv.invoice_number}" can't be approved while it is "${inv.match_status}". ${inv.hold_reason || ""}`.trim(),
        code: "three_way_match_not_passed",
      };
    }

    // Re-run the match on current data: the PO may have been amended or other invoices paid since.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ctx = await loadMatchContext(supabaseAdmin, inv.po_id, {
      excludeInvoiceId: inv.id,
      isServicePo: inv.is_service_po,
      serviceCertUrl: inv.service_completion_cert_url,
      isAdvance: !!(inv.gst_details_json as any)?.is_advance,
      advanceAdjusted: Number((inv.gst_details_json as any)?.advance_adjusted || 0),
    });
    const recheck = evaluateThreeWayMatch(ctx, inv.invoice_amount);
    // An EVP-approved deviation stands as long as the gap is still within tolerance.
    const deviationHolds =
      inv.deviation_status === "approved" &&
      deviationEligible(recheck, await loadTolerance(supabaseAdmin));
    if (recheck.matchStatus !== "matched" && !deviationHolds) {
      await supabaseAdmin
        .from("invoices")
        .update({
          match_status: "on_hold",
          hold_reason: recheck.holdReason,
          hold_code: recheck.holdCode,
          held_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", inv.id);
      await logEvent(supabaseAdmin, inv.id, "held", {
        from: "matched",
        to: "on_hold",
        notes: recheck.holdReason,
        actor: context.userId,
      });
      return {
        ok: false as const,
        error: `Invoice "${inv.invoice_number}" no longer matches and was put on hold: ${recheck.holdReason}`,
        code: "three_way_match_not_passed",
      };
    }

    const { error: upErr } = await supabaseAdmin
      .from("invoices")
      .update({
        match_status: "approved",
        approved_by: context.userId,
        approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", inv.id);

    if (upErr) return { ok: false as const, error: upErr.message };
    await logEvent(supabaseAdmin, inv.id, "approved", {
      from: "matched",
      to: "approved",
      amount: Number(inv.invoice_amount),
      notes:
        [deviationHolds ? "Approved under EVP deviation." : null, data.remarks]
          .filter(Boolean)
          .join(" ") || null,
      actor: context.userId,
    });

    return { ok: true as const, invoiceId: inv.id, status: "approved" };
  });

export const recordPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: RecordPaymentInput) => input)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const { ForbiddenError } = await import("@/server/procurement/errors");

    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (
      !held.includes("admin") &&
      !held.includes("director_admin_finance") &&
      !held.includes("finance")
    ) {
      throw new ForbiddenError(
        `Recording payment requires Finance role authorization. You hold: ${held.join(", ") || "none"}.`,
      );
    }

    const { checkUserRateLimit } = await import("@/server/security/rateLimit");
    const rl = checkUserRateLimit("recordPayment", context.userId, 15, 60_000);
    if (!rl.ok) throw new Error(rl.error);

    const { data: inv, error: invErr } = await db
      .from("invoices")
      .select("id, invoice_number, po_id, match_status, invoice_amount, approved_amount, gst_details_json")
      .eq("id", data.invoice_id)
      .single();

    if (invErr || !inv) return { ok: false as const, error: "Invoice not found" };
    const payable = committed(inv);

    // Separation of duties: whoever created the purchase order doesn't release its payment.
    if (inv.po_id) {
      const { supabaseAdmin: sodDb } = await import("@/integrations/supabase/client.server");
      const { data: order } = await sodDb
        .from("purchase_orders")
        .select("created_by")
        .eq("id", inv.po_id)
        .maybeSingle();
      if (order?.created_by && order.created_by === context.userId) {
        return {
          ok: false as const,
          error: "You created this purchase order, so someone else must record its payment.",
          code: "separation_of_duties",
        };
      }
    }

    // Strict Gate: Invoice must be approved before payment
    if (inv.match_status !== "approved") {
      return {
        ok: false as const,
        error: `Payment can't be recorded yet: invoice "${inv.invoice_number}" is "${inv.match_status}". Approve the invoice first.`,
        code: "invoice_not_approved",
      };
    }

    const paymentAmount = Number(data.amount) || payable;
    if (Math.abs(paymentAmount - payable) > 1) {
      return {
        ok: false as const,
        error: `Payment must equal the approved amount of Rs. ${payable.toLocaleString("en-IN")} (entered Rs. ${paymentAmount.toLocaleString("en-IN")}).`,
        code: "payment_amount_mismatch",
      };
    }

    // Service-role client: both payments INSERT and invoices UPDATE are blocked for authenticated users.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Idempotency & concurrency check: ensure payment has not already been recorded
    const { data: existingPayment } = await supabaseAdmin
      .from("payments")
      .select("id")
      .eq("invoice_id", inv.id)
      .limit(1);

    if (existingPayment && existingPayment.length > 0) {
      return {
        ok: false as const,
        error: `A payment has already been recorded for invoice "${inv.invoice_number}".`,
        code: "payment_already_recorded",
      };
    }

    // Atomically transition invoice from approved to paid to lock out race conditions
    const { data: claimedInvoice, error: claimErr } = await supabaseAdmin
      .from("invoices")
      .update({ match_status: "paid", updated_at: new Date().toISOString() })
      .eq("id", inv.id)
      .eq("match_status", "approved")
      .select("id")
      .maybeSingle();

    if (claimErr || !claimedInvoice) {
      return {
        ok: false as const,
        error: `Payment is already being processed or has already been recorded for invoice "${inv.invoice_number}".`,
        code: "payment_already_recorded",
      };
    }

    // 1. Insert Payment
    const { data: payment, error: pErr } = await supabaseAdmin
      .from("payments")
      .insert({
        invoice_id: inv.id,
        po_id: inv.po_id,
        amount: paymentAmount,
        payment_mode: data.payment_mode || "bank_transfer",
        payment_terms_ref: data.remarks || data.payment_terms_ref || null,
        external_ref: data.external_ref ?? null,
        paid_by: context.userId,
      })
      .select("*")
      .single();

    if (pErr) {
      // Revert invoice match_status if payment insert failed
      await supabaseAdmin
        .from("invoices")
        .update({ match_status: "approved", updated_at: new Date().toISOString() })
        .eq("id", inv.id);
      return { ok: false as const, error: pErr.message, code: "insert_payment_failed" };
    }

    // 2. Log event
    await logEvent(supabaseAdmin, inv.id, "paid", {
      from: "approved",
      to: "paid",
      amount: paymentAmount,
      notes: data.external_ref ? `UTR ${data.external_ref}` : null,
      actor: context.userId,
    });

    // Budget: advance payments stay committed until goods are received and the final payment is sent.
    const isAdvanceInvoice = Boolean((inv.gst_details_json as any)?.is_advance);
    const advanceAdjusted = isAdvanceInvoice
      ? 0
      : Math.max(0, Number((inv.gst_details_json as any)?.advance_adjusted || 0));
    const budget = inv.po_id ? await import("@/server/procurement/budget") : null;
    if (budget && inv.po_id && !isAdvanceInvoice) {
      const spendAmount = paymentAmount + advanceAdjusted;
      await budget.spendForPayment(supabaseAdmin as any, {
        poId: inv.po_id,
        invoiceId: inv.id,
        amount: spendAmount,
        actorId: context.userId,
        notes:
          advanceAdjusted > 0
            ? `Invoice ${inv.invoice_number} paid (incl. ₹${advanceAdjusted.toLocaleString("en-IN")} advance settled)`
            : `Invoice ${inv.invoice_number} paid`,
      });
    }

    // 3. Check PO settlement and close PO if fully invoiced
    if (inv.po_id) {
      const { data: allInvoices } = await db
        .from("invoices")
        .select("invoice_amount, approved_amount, match_status")
        .eq("po_id", inv.po_id);

      const { data: po } = await db
        .from("purchase_orders")
        .select("total_value")
        .eq("id", inv.po_id)
        .single();

      // Paid in full, or fully billed with every invoice paid (deductions are final).
      const { isOrderSettled } = await import("@/lib/procurement/threeWayMatch");
      const isFull = isOrderSettled(Number(po?.total_value || 0), allInvoices ?? []);

      // Use service-role client: "POs direct client updates denied" RLS blocks this for authenticated users.
      const { error: poUpErr } = await supabaseAdmin
        .from("purchase_orders")
        .update({
          status: isFull ? "closed" : "partially_closed",
          closed_at: isFull ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", inv.po_id);

      if (poUpErr) console.error("[recordPayment] PO settlement update failed:", poUpErr.message);
      if (!poUpErr && isFull && budget) {
        await budget.releasePoRemainder(
          supabaseAdmin as any,
          inv.po_id,
          context.userId,
          "Order settled",
        );
      }
    }

    return { ok: true as const, payment, status: "paid" };
  });

export const listInvoices = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input?: { po_id?: string; vendor_id?: string; match_status?: string }) => input)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    let query = db
      .from("invoices")
      .select(
        `
        *,
        purchase_orders (
          id, po_number, total_value, price, taxes, type, status,
          purchase_requisitions (id, pr_number, category, departments(id, name))
        ),
        vendors (id, name, gst_number, pan_number),
        grns (id, grn_number, accepted_value, status),
        payments (id, amount, paid_at, payment_mode, external_ref, payment_terms_ref),
        invoice_events (id, action, from_status, to_status, amount, notes, created_at)
      `,
      )
      .order("created_at", { ascending: false });

    if (data?.po_id) query = query.eq("po_id", data.po_id);
    if (data?.vendor_id) query = query.eq("vendor_id", data.vendor_id);
    if (data?.match_status) query = query.eq("match_status", data.match_status);

    const { data: list, error } = await query;
    if (error) return { ok: false as const, error: error.message };

    // For on-hold invoices, tell the UI what can still be paid and whether an EVP deviation is possible.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const tolerance = await loadTolerance(supabaseAdmin);
    const invoices = await Promise.all(
      (list ?? []).map(async (inv: any) => {
        const events = [...(inv.invoice_events ?? [])].sort((a: any, b: any) =>
          String(a.created_at).localeCompare(String(b.created_at)),
        );
        if (inv.match_status !== "on_hold") return { ...inv, invoice_events: events };
        const ctx = await loadMatchContext(supabaseAdmin, inv.po_id, {
          excludeInvoiceId: inv.id,
          isServicePo: inv.is_service_po,
          serviceCertUrl: inv.service_completion_cert_url,
        });
        const result = evaluateThreeWayMatch(ctx, inv.invoice_amount);
        return {
          ...inv,
          invoice_events: events,
          resolution: {
            holdCode: result.holdCode ?? inv.hold_code,
            payableCap: result.payableCap,
            gap: result.gap,
            deviationEligible: deviationEligible(result, tolerance),
            tolerance,
          },
        };
      }),
    );
    return { ok: true as const, invoices };
  });

/** SOP §8.7: hold → return to the vendor for a corrected invoice. Reason required. */
export const returnInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { invoice_id: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const held = await callerRoles(context);
    if (!RESOLVER_ROLES.some((r) => held.includes(r)))
      return {
        ok: false as const,
        error: "Only Finance or the procurement team can return an invoice.",
      };
    if (!data.reason?.trim())
      return { ok: false as const, error: "Enter what the vendor needs to correct." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inv } = await supabaseAdmin
      .from("invoices")
      .select("id, match_status, invoice_number")
      .eq("id", data.invoice_id)
      .maybeSingle();
    if (!inv) return { ok: false as const, error: "Invoice not found" };
    if (!["on_hold", "matched", "pending"].includes(inv.match_status)) {
      return {
        ok: false as const,
        error: `Invoice "${inv.invoice_number}" is ${inv.match_status} and can't be returned.`,
      };
    }
    const { error } = await supabaseAdmin
      .from("invoices")
      .update({ match_status: "returned", updated_at: new Date().toISOString() })
      .eq("id", inv.id);
    if (error) return { ok: false as const, error: error.message };
    await logEvent(supabaseAdmin, inv.id, "returned", {
      from: inv.match_status,
      to: "returned",
      notes: data.reason.trim(),
      actor: context.userId,
    });
    return { ok: true as const };
  });

/**
 * SOP §8.7 "necessary deductions": approve a lower payable amount for an on-hold invoice that
 * was over-billed (vs the PO) or billed for more than was accepted (vs the GRN). Every rupee
 * deducted needs a reason. Whoever received the goods can't approve the invoice (§8.7 SoD).
 */
export const approveWithDeductions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: {
      invoice_id: string;
      payable_amount: number;
      deductions: Deduction[];
      notes?: string | null;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const held = await callerRoles(context);
    if (!FINANCE_ROLES.some((r) => held.includes(r)))
      return { ok: false as const, error: "Only Finance can approve an invoice with deductions." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inv } = await supabaseAdmin
      .from("invoices")
      .select(
        "id, po_id, invoice_number, invoice_amount, match_status, is_service_po, service_completion_cert_url, submitted_by",
      )
      .eq("id", data.invoice_id)
      .maybeSingle();
    if (!inv) return { ok: false as const, error: "Invoice not found" };
    if (inv.match_status !== "on_hold") {
      return {
        ok: false as const,
        error: `Only an on-hold invoice can be approved with deductions (this one is ${inv.match_status}).`,
      };
    }

    const conflict = await approverConflict(supabaseAdmin, inv, context.userId);
    if (conflict) return { ok: false as const, error: conflict };

    const ctx = await loadMatchContext(supabaseAdmin, inv.po_id, {
      excludeInvoiceId: inv.id,
      isServicePo: inv.is_service_po,
      serviceCertUrl: inv.service_completion_cert_url,
    });
    const result = evaluateThreeWayMatch(ctx, inv.invoice_amount);
    if (result.holdCode !== "exceeds_po" && result.holdCode !== "exceeds_grn") {
      return {
        ok: false as const,
        error:
          result.holdCode === "no_grn"
            ? "No goods have been accepted yet, so nothing can be paid. Complete the GRN first."
            : "This invoice now matches; approve it normally.",
      };
    }
    const deductions = (data.deductions ?? []).map((d) => ({
      reason: String(d.reason ?? "").trim(),
      amount: Number(d.amount),
    }));
    const invalid = validateDeductions(
      inv.invoice_amount,
      data.payable_amount,
      result.payableCap,
      deductions,
    );
    if (invalid) return { ok: false as const, error: invalid };

    const payable = Number(data.payable_amount);
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from("invoices")
      .update({
        match_status: "approved",
        approved_amount: payable,
        deductions_json: deductions,
        approved_by: context.userId,
        approved_at: now,
        updated_at: now,
      })
      .eq("id", inv.id);
    if (error) return { ok: false as const, error: error.message };
    await logEvent(supabaseAdmin, inv.id, "approved_with_deductions", {
      from: "on_hold",
      to: "approved",
      amount: payable,
      notes: [
        deductions.map((d) => `${d.reason}: Rs. ${d.amount.toLocaleString("en-IN")}`).join("; "),
        data.notes?.trim(),
      ]
        .filter(Boolean)
        .join(" — "),
      actor: context.userId,
    });
    return { ok: true as const, payable };
  });

/** SOP §VII.6: ask the EVP to accept a small, documented over-billing as a deviation. */
export const requestDeviation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { invoice_id: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const held = await callerRoles(context);
    if (!RESOLVER_ROLES.some((r) => held.includes(r)))
      return {
        ok: false as const,
        error: "Only Finance or the procurement team can request a deviation.",
      };
    if (!data.reason?.trim())
      return { ok: false as const, error: "Explain why this difference should be accepted." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inv } = await supabaseAdmin
      .from("invoices")
      .select(
        "id, po_id, invoice_amount, match_status, deviation_status, is_service_po, service_completion_cert_url",
      )
      .eq("id", data.invoice_id)
      .maybeSingle();
    if (!inv) return { ok: false as const, error: "Invoice not found" };
    if (inv.match_status !== "on_hold")
      return { ok: false as const, error: "Only an on-hold invoice can go for a deviation." };
    if (inv.deviation_status === "requested")
      return { ok: false as const, error: "A deviation is already waiting for the EVP." };
    const ctx = await loadMatchContext(supabaseAdmin, inv.po_id, {
      excludeInvoiceId: inv.id,
      isServicePo: inv.is_service_po,
      serviceCertUrl: inv.service_completion_cert_url,
    });
    const tolerance = await loadTolerance(supabaseAdmin);
    const result = evaluateThreeWayMatch(ctx, inv.invoice_amount);
    if (!deviationEligible(result, tolerance)) {
      return {
        ok: false as const,
        error: `This difference (Rs. ${result.gap.toLocaleString("en-IN")}) is outside what can be accepted as a deviation. Deduct it, return the invoice, or amend the PO.`,
      };
    }
    const { error } = await supabaseAdmin
      .from("invoices")
      .update({
        deviation_status: "requested",
        deviation_reason: data.reason.trim(),
        deviation_requested_by: context.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", inv.id);
    if (error) return { ok: false as const, error: error.message };
    await logEvent(supabaseAdmin, inv.id, "deviation_requested", {
      from: "on_hold",
      to: "on_hold",
      amount: result.gap,
      notes: data.reason.trim(),
      actor: context.userId,
    });
    return { ok: true as const };
  });

/** EVP decides a deviation. The requester can't decide their own; approval re-checks eligibility. */
export const decideDeviation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { invoice_id: string; approve: boolean; remarks?: string | null }) => input)
  .handler(async ({ data, context }) => {
    const held = await callerRoles(context);
    if (!held.includes("evp") && !held.includes("admin"))
      return {
        ok: false as const,
        error: "Only the Executive Vice President (EVP) can decide a deviation.",
      };
    if (!data.approve && !data.remarks?.trim())
      return { ok: false as const, error: "Enter a reason for rejecting." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inv } = await supabaseAdmin
      .from("invoices")
      .select(
        "id, po_id, invoice_amount, match_status, deviation_status, deviation_requested_by, is_service_po, service_completion_cert_url",
      )
      .eq("id", data.invoice_id)
      .maybeSingle();
    if (!inv) return { ok: false as const, error: "Invoice not found" };
    if (inv.deviation_status !== "requested")
      return { ok: false as const, error: "No deviation is waiting on this invoice." };
    if (inv.deviation_requested_by === context.userId) {
      return {
        ok: false as const,
        error: "You requested this deviation, so another approver must decide it.",
      };
    }
    const now = new Date().toISOString();
    if (data.approve) {
      const ctx = await loadMatchContext(supabaseAdmin, inv.po_id, {
        excludeInvoiceId: inv.id,
        isServicePo: inv.is_service_po,
        serviceCertUrl: inv.service_completion_cert_url,
      });
      if (
        !deviationEligible(
          evaluateThreeWayMatch(ctx, inv.invoice_amount),
          await loadTolerance(supabaseAdmin),
        )
      ) {
        return {
          ok: false as const,
          error:
            "The difference is no longer within the deviation limit; it must be deducted or corrected.",
        };
      }
    }
    const { error } = await supabaseAdmin
      .from("invoices")
      .update(
        data.approve
          ? {
              deviation_status: "approved",
              deviation_approved_by: context.userId,
              deviation_approved_at: now,
              match_status: "matched",
              hold_code: null,
              updated_at: now,
            }
          : {
              deviation_status: "rejected",
              deviation_approved_by: context.userId,
              deviation_approved_at: now,
              updated_at: now,
            },
      )
      .eq("id", inv.id);
    if (error) return { ok: false as const, error: error.message };
    await logEvent(
      supabaseAdmin,
      inv.id,
      data.approve ? "deviation_approved" : "deviation_rejected",
      {
        from: "on_hold",
        to: data.approve ? "matched" : "on_hold",
        notes: data.remarks?.trim() || null,
        actor: context.userId,
      },
    );
    return { ok: true as const };
  });

export interface TallyPaymentSyncItem {
  invoiceNumber: string;
  amount?: number;
  paidAt?: string;
  externalRef?: string;
  paymentMode?: string;
  tallyVoucherNo?: string;
}

export const reconcileTallyPayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { payments: TallyPaymentSyncItem[] }) => input)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const { ForbiddenError } = await import("@/server/procurement/errors");

    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (
      !held.includes("admin") &&
      !held.includes("director_admin_finance") &&
      !held.includes("finance")
    ) {
      throw new ForbiddenError(
        `Importing Tally payments requires Finance role authorization. You hold: ${held.join(", ") || "none"}.`,
      );
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: allInvoices, error: fetchErr } = await supabaseAdmin
      .from("invoices")
      .select("id, invoice_number, po_id, match_status, invoice_amount, approved_amount");

    if (fetchErr) return { ok: false as const, error: fetchErr.message };

    const invByNorm = new Map<string, any>();
    for (const inv of allInvoices ?? []) {
      invByNorm.set(normalizeInvoiceNumber(inv.invoice_number), inv);
    }

    const updated: Array<{ invoiceNumber: string; amount: number; externalRef: string }> = [];
    const skipped: Array<{ invoiceNumber: string; reason: string }> = [];
    const notFound: string[] = [];

    for (const item of data.payments ?? []) {
      const norm = normalizeInvoiceNumber(item.invoiceNumber || "");
      if (!norm) continue;

      const inv = invByNorm.get(norm);
      if (!inv) {
        notFound.push(item.invoiceNumber);
        continue;
      }

      if (inv.match_status === "paid") {
        skipped.push({ invoiceNumber: inv.invoice_number, reason: "Already marked paid" });
        continue;
      }

      if (inv.match_status !== "approved") {
        skipped.push({
          invoiceNumber: inv.invoice_number,
          reason: `Invoice status is "${inv.match_status}" (must be approved first)`,
        });
        continue;
      }

      const payable = committed(inv);
      const importAmount = Number(item.amount) > 0 ? Number(item.amount) : payable;
      if (Math.abs(importAmount - payable) > 1) {
        skipped.push({
          invoiceNumber: inv.invoice_number,
          reason: `Amount mismatch (Tally: ₹${importAmount.toLocaleString("en-IN")} vs App: ₹${payable.toLocaleString("en-IN")})`,
        });
        continue;
      }

      const { data: existingPayment } = await supabaseAdmin
        .from("payments")
        .select("id")
        .eq("invoice_id", inv.id)
        .limit(1);

      if (existingPayment && existingPayment.length > 0) {
        skipped.push({ invoiceNumber: inv.invoice_number, reason: "Payment already recorded" });
        continue;
      }

      const now = new Date().toISOString();
      const paidAtIso =
        item.paidAt && /^\d{4}-\d{2}-\d{2}/.test(item.paidAt)
          ? `${item.paidAt.slice(0, 10)}T12:00:00.000Z`
          : now;

      const { data: claimed, error: claimErr } = await supabaseAdmin
        .from("invoices")
        .update({ match_status: "paid", updated_at: now })
        .eq("id", inv.id)
        .eq("match_status", "approved")
        .select("id")
        .maybeSingle();

      if (claimErr || !claimed) {
        skipped.push({ invoiceNumber: inv.invoice_number, reason: "Could not claim invoice" });
        continue;
      }

      const extRef = item.externalRef?.trim() || `TALLY-${item.tallyVoucherNo || inv.invoice_number}`;
      const { error: payErr } = await supabaseAdmin.from("payments").insert({
        invoice_id: inv.id,
        po_id: inv.po_id,
        amount: importAmount,
        paid_at: paidAtIso,
        payment_mode: item.paymentMode || "bank_transfer",
        payment_terms_ref: `Imported from TallyPrime (Vch: ${item.tallyVoucherNo || extRef})`,
        external_ref: extRef,
        paid_by: context.userId,
      });

      if (payErr) {
        await supabaseAdmin
          .from("invoices")
          .update({ match_status: "approved", updated_at: new Date().toISOString() })
          .eq("id", inv.id);
        skipped.push({ invoiceNumber: inv.invoice_number, reason: payErr.message });
        continue;
      }

      await logEvent(supabaseAdmin, inv.id, "paid", {
        from: "approved",
        to: "paid",
        amount: importAmount,
        notes: `Reconciled from TallyPrime Payment Register (Ref: ${extRef})`,
        actor: context.userId,
      });

      inv.match_status = "paid";
      updated.push({
        invoiceNumber: inv.invoice_number,
        amount: importAmount,
        externalRef: extRef,
      });
    }

    return { ok: true as const, updated, skipped, notFound };
  });
