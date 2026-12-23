/** Vendor empanelment server functions (SOP §8.2). */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type VendorApplicationInput = {
  name: string;
  registered_address: string | null;
  email?: string | null;
  phone?: string | null;
  gst_number: string | null;
  pan_number: string | null;
  contact_person?: string | null;
  categories?: string[] | null;
  bank_details: Record<string, any> | null;
  documents?: { doc_type: string; file_url: string }[];
};

async function rolesOf(context: any) {
  const db = context.supabase as any;
  const { getCallerRoles } = await import("@/server/procurement/roles");
  const roles = await getCallerRoles(db, context.userId);
  return { db, held: roles.map((r) => r.role) };
}

/** Vendor phone is mandatory: it's where WhatsApp sends the PO and quotation links. */
function vendorPhoneError(phone: unknown): string | null {
  const digits = String(phone ?? "").replace(/[\s-]/g, "");
  return /^\+?[0-9]{10,15}$/.test(digits)
    ? null
    : "Enter the vendor's phone number (10–15 digits); it's used for WhatsApp.";
}

function deny(held: string[], allowed: string[], action: string) {
  if (held.includes("admin")) return null;
  if (allowed.some((a) => held.includes(a))) return null;
  return {
    ok: false as const,
    error: `You are not permitted to ${action}. Required role: ${allowed.join(" or ")}. You hold: ${held.join(", ") || "none"}.`,
  };
}

export const applyEmpanelment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: VendorApplicationInput) => input)
  .handler(async ({ data, context }) => {
    const { isReadOnlyUser } = await import("@/lib/roleAliases");
    if (isReadOnlyUser((await rolesOf(context)).held))
      return { ok: false as const, error: "Your role has read-only access." };

    const name = (data.name ?? "").trim();
    const contactPerson = String(
      data.contact_person || (data.bank_details as any)?.contact_person || "",
    ).trim();
    const email = String(data.email || (data.bank_details as any)?.email || "").trim();
    const phone = String(data.phone || (data.bank_details as any)?.phone || "").trim();
    const address = String(data.registered_address ?? "").trim();
    const gst = String(data.gst_number ?? "").trim().toUpperCase();
    const pan = String(data.pan_number ?? "").trim().toUpperCase();
    const bankName = String((data.bank_details as any)?.bank_name ?? "").trim();
    const accountNo = String(
      (data.bank_details as any)?.account_no ?? (data.bank_details as any)?.account_number ?? "",
    ).trim();
    const ifsc = String(
      (data.bank_details as any)?.ifsc ?? (data.bank_details as any)?.ifsc_code ?? "",
    )
      .trim()
      .toUpperCase();

    if (!name) return { ok: false as const, error: "Vendor legal name is required." };
    if (!contactPerson) return { ok: false as const, error: "Contact person name is required." };
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return { ok: false as const, error: "A valid email address is required." };
    const phoneErr = vendorPhoneError(phone);
    if (phoneErr) return { ok: false as const, error: phoneErr };
    if (!address) return { ok: false as const, error: "Registered address is required." };
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gst))
      return { ok: false as const, error: "Enter a valid 15-character GSTIN (e.g. 29ABCDE1234F1Z5)." };
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan))
      return { ok: false as const, error: "Enter a valid 10-character PAN number (e.g. ABCDE1234F)." };
    if (!bankName) return { ok: false as const, error: "Bank name is required." };
    if (!accountNo || !/^[0-9]{6,20}$/.test(accountNo))
      return { ok: false as const, error: "Enter a valid bank account number (6–20 digits)." };
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc))
      return { ok: false as const, error: "Enter a valid 11-character Bank IFSC code (e.g. HDFC0001234)." };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Enforce unique PAN number (2 vendors may share the same GSTIN, but PAN must be unique)
    const { data: existingPan } = await supabaseAdmin
      .from("vendors")
      .select("id, name")
      .ilike("pan_number", pan)
      .limit(1)
      .maybeSingle();

    if (existingPan) {
      return {
        ok: false as const,
        error: `Vendor with this PAN number (${pan}) already exists (${existingPan.name}).`,
      };
    }

    // Consolidate bank details, contact person, email, phone, and categories into JSON
    const mergedDetails = {
      ...(data.bank_details ?? {}),
      bank_name: bankName,
      account_no: accountNo,
      ifsc,
      email,
      phone,
      contact_person: contactPerson,
      categories: data.categories || (data.bank_details as any)?.categories || [],
    };

    const { data: vendor, error } = await supabaseAdmin
      .from("vendors")
      .insert({
        name,
        registered_address: address,
        gst_number: gst,
        pan_number: pan,
        bank_details_json: mergedDetails,
        status: "applied",
        created_by: context.userId,
      })
      .select(
        "id, name, status, registered_address, gst_number, pan_number, bank_details_json, created_at",
      )
      .single();

    if (error) return { ok: false as const, error: error.message };

    if (data.documents?.length) {
      await supabaseAdmin.from("vendor_documents").insert(
        data.documents.map((d) => ({
          vendor_id: vendor.id,
          doc_type: d.doc_type,
          file_url: d.file_url,
        })),
      );
    }
    return { ok: true as const, vendor };
  });

export type GstinLookupResult = {
  gstin: string;
  legal_name: string;
  trade_name: string;
  taxpayer_type: string;
  registration_date: string;
  address: string;
  status: string;
  pan_number: string;
};

function formatPradrAddress(pradr: any): string {
  if (!pradr) return "";
  if (typeof pradr === "string") return pradr.trim();
  const a = pradr.addr ?? pradr;
  if (typeof a === "string") return a.trim();
  const parts = [a.bno, a.flno, a.bnm, a.st, a.loc, a.dst, a.stcd]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean);
  const base = parts.join(", ");
  const pin = String(a.pncd ?? "").trim();
  if (base && pin) return `${base} — ${pin}`;
  return base || pin;
}

export const fetchGstinDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { gstin: string }) => input)
  .handler(async ({ data }) => {
    const gstin = String(data?.gstin ?? "")
      .trim()
      .toUpperCase();

    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
      return {
        ok: false as const,
        code: "INVALID_GSTIN" as const,
        error: "Enter a valid 15-character GSTIN (e.g. 29ABCDE1234F1Z5).",
      };
    }

    const apiKey = process.env.GSTIN_API_KEY?.trim();
    if (!apiKey) {
      return {
        ok: false as const,
        code: "MISSING_API_KEY" as const,
        error:
          "GSTIN API key is not configured on the server (GSTIN_API_KEY). You can still enter the details manually.",
      };
    }

    const baseUrl = (process.env.GSTIN_API_BASE_URL || "https://www.gstinapi.in").replace(
      /\/+$/,
      "",
    );

    try {
      const response = await fetch(`${baseUrl}/v1/gstin/${encodeURIComponent(gstin)}`, {
        method: "GET",
        headers: {
          "x-api-key": apiKey,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10000),
      });

      const raw = await response.json().catch(() => null);
      if (!response.ok || !raw || raw.success === false || raw.error) {
        const msg =
          raw?.message ||
          raw?.error?.message ||
          (typeof raw?.error === "string" ? raw.error : null) ||
          `GSTIN lookup failed (HTTP ${response.status}).`;
        return {
          ok: false as const,
          code: "FETCH_FAILED" as const,
          error: `${msg} You can enter the vendor details manually.`,
        };
      }

      const payload = raw.data ?? raw.result ?? raw;
      const legalName = String(
        payload.legal_name ?? payload.legalName ?? payload.lgnm ?? "",
      ).trim();
      const tradeName = String(
        payload.trade_name ?? payload.tradeName ?? payload.tradeNam ?? "",
      ).trim();
      const taxpayerType = String(
        payload.taxpayer_type ?? payload.taxpayerType ?? payload.dty ?? "",
      ).trim();
      const registrationDate = String(
        payload.registration_date ?? payload.registrationDate ?? payload.rgdt ?? "",
      ).trim();
      const address = String(
        payload.address ??
          payload.registered_address ??
          formatPradrAddress(payload.pradr ?? payload.principal_address) ??
          "",
      ).trim();
      const status = String(payload.status ?? payload.sts ?? "").trim();

      if (!legalName && !tradeName && !address) {
        return {
          ok: false as const,
          code: "EMPTY_RESPONSE" as const,
          error:
            "GSTIN API returned no company details for this number. Please enter the details manually.",
        };
      }

      const details: GstinLookupResult = {
        gstin,
        legal_name: legalName || tradeName,
        trade_name: tradeName,
        taxpayer_type: taxpayerType,
        registration_date: registrationDate,
        address,
        status,
        pan_number: gstin.slice(2, 12),
      };

      return { ok: true as const, details };
    } catch (err: any) {
      return {
        ok: false as const,
        code: "NETWORK_ERROR" as const,
        error: `${err?.message || "Could not reach GSTIN verification service."} You can enter the details manually.`,
      };
    }
  });

export const evaluateVendor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: {
      vendor_id: string;
      technical_capability: number;
      experience_past_performance: number;
      service_support: number;
      financial_reasonableness: number;
      decision: "recommend" | "not_recommend";
      notes?: string | null;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { held } = await rolesOf(context);
    const d = deny(
      held,
      ["procurement_officer", "procurement_executive", "purchase_committee", "evp"],
      "evaluate vendors",
    );
    if (d) return d;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: existingEval } = await supabaseAdmin
      .from("vendor_evaluations")
      .select("id")
      .eq("vendor_id", data.vendor_id)
      .order("decided_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const evalPayload = {
      technical_capability: data.technical_capability,
      experience_past_performance: data.experience_past_performance,
      service_support: data.service_support,
      financial_reasonableness: data.financial_reasonableness,
      decision: data.decision,
      decided_by: context.userId,
      decided_at: new Date().toISOString(),
      notes: data.notes ?? null,
    };

    const { error } = existingEval
      ? await supabaseAdmin.from("vendor_evaluations").update(evalPayload).eq("id", existingEval.id)
      : await supabaseAdmin
          .from("vendor_evaluations")
          .insert({ vendor_id: data.vendor_id, ...evalPayload });
    if (error) return { ok: false as const, error: error.message };

    const { error: updateError } = await supabaseAdmin
      .from("vendors")
      .update({ status: "under_review", updated_at: new Date().toISOString() })
      .eq("id", data.vendor_id);
    if (updateError) return { ok: false as const, error: updateError.message };

    return { ok: true as const };
  });

/** EVP only — grants 1-year empanelment validity (SOP §8.2). */
export const approveEmpanelment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { vendor_id: string; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    const { held } = await rolesOf(context);
    const d = deny(held, ["evp"], "approve vendor empanelment");
    if (d) return d;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // If vendor was not previously evaluated, auto-record EVP recommendation
    const { data: existing } = await supabaseAdmin
      .from("vendor_evaluations")
      .select("id")
      .eq("vendor_id", data.vendor_id)
      .limit(1);

    if (!existing || existing.length === 0) {
      await supabaseAdmin.from("vendor_evaluations").insert({
        vendor_id: data.vendor_id,
        technical_capability: 85,
        experience_past_performance: 85,
        service_support: 85,
        financial_reasonableness: 85,
        decision: "recommend",
        decided_by: context.userId,
        notes: data.notes || "Approved directly by EVP",
      });
    }

    const today = new Date();
    const expiry = new Date(today);
    expiry.setFullYear(expiry.getFullYear() + 1);

    const { data: updated, error } = await supabaseAdmin
      .from("vendors")
      .update({
        status: "empanelled",
        empanelled_on: today.toISOString().slice(0, 10),
        empanelment_expiry: expiry.toISOString().slice(0, 10),
        updated_at: today.toISOString(),
      })
      .eq("id", data.vendor_id)
      .select("id, name, status, empanelled_on, empanelment_expiry")
      .single();

    if (error) return { ok: false as const, error: error.message };

    // Notify vendor via SMTP
    import("@/server/email/notificationDispatcher")
      .then(({ notifyVendorEmpanelmentStatus }) =>
        notifyVendorEmpanelmentStatus({
          vendorId: data.vendor_id,
          status: "empanelled",
          validUntil: expiry.toISOString().slice(0, 10),
        }),
      )
      .catch((e) => console.warn("[Email] Vendor empanelment notification failed:", e));

    return {
      ok: true as const,
      vendor: updated,
      empanelled_on: today.toISOString().slice(0, 10),
      empanelment_expiry: expiry.toISOString().slice(0, 10),
    };
  });

export const rejectEmpanelment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { vendor_id: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const { held } = await rolesOf(context);
    const d = deny(held, ["evp"], "reject vendor empanelment");
    if (d) return d;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("vendors")
      .update({ status: "rejected", updated_at: new Date().toISOString() })
      .eq("id", data.vendor_id);
    if (error) return { ok: false as const, error: error.message };

    await supabaseAdmin.from("vendor_evaluations").insert({
      vendor_id: data.vendor_id,
      decision: "not_recommend",
      decided_by: context.userId,
      notes: data.reason,
    });
    return { ok: true as const };
  });

export const suspendVendor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { vendor_id: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const { held } = await rolesOf(context);
    const d = deny(held, ["evp", "director_admin_finance"], "suspend a vendor");
    if (d) return d;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("vendors")
      .update({ status: "suspended", updated_at: new Date().toISOString() })
      .eq("id", data.vendor_id);
    if (error) return { ok: false as const, error: error.message };
    return { ok: true as const };
  });

export const blacklistVendor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { vendor_id: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const { held } = await rolesOf(context);
    const d = deny(held, ["evp"], "debar or blacklist a vendor");
    if (d) return d;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("vendors")
      .update({ status: "debarred", updated_at: new Date().toISOString() })
      .eq("id", data.vendor_id);
    if (error) return { ok: false as const, error: error.message };

    await supabaseAdmin.from("vendor_blacklist").insert({
      vendor_id: data.vendor_id,
      reason: data.reason,
      blacklisted_by: context.userId,
    });
    return { ok: true as const };
  });

export const reinstateVendor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: { vendor_id: string; status: "empanelled" | "under_review" }) => input,
  )
  .handler(async ({ data, context }) => {
    const { held } = await rolesOf(context);
    const d = deny(held, ["evp"], "reinstate a debarred vendor");
    if (d) return d;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const today = new Date();
    const expiry = new Date(today);
    expiry.setFullYear(expiry.getFullYear() + 1);

    const patch =
      data.status === "empanelled"
        ? {
            status: "empanelled",
            empanelled_on: today.toISOString().slice(0, 10),
            empanelment_expiry: expiry.toISOString().slice(0, 10),
            updated_at: today.toISOString(),
          }
        : {
            status: "under_review",
            updated_at: today.toISOString(),
          };

    const { error } = await supabaseAdmin
      .from("vendors")
      .update(patch)
      .eq("id", data.vendor_id);
    if (error) return { ok: false as const, error: error.message };
    return { ok: true as const };
  });

export const listVendorsForReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: vendors, error } = await supabaseAdmin
      .from("vendors")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Failed to fetch vendors:", error.message);
    }

    // Also fetch evaluations so UI knows if an applied vendor has been evaluated
    const { data: evals } = await supabaseAdmin
      .from("vendor_evaluations")
      .select(
        "id, vendor_id, technical_capability, experience_past_performance, service_support, financial_reasonableness, decision, notes, decided_at",
      )
      .order("decided_at", { ascending: false });

    const { getCallerRoles } = await import("@/server/procurement/roles");
    const roles = await getCallerRoles(context.supabase as any, context.userId);

    return {
      vendors: vendors ?? [],
      evaluations: evals ?? [],
      roles: roles.map((r) => r.role),
    };
  });

export const updateVendorContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: { vendor_id: string; email: string; phone: string; contact_person?: string | null }) =>
      input,
  )
  .handler(async ({ data, context }) => {
    const { held } = await rolesOf(context);
    const d = deny(held, ["admin", "evp", "procurement_officer"], "update vendor contact details");
    if (d) return d;
    const phoneErr = vendorPhoneError(data.phone);
    if (phoneErr) return { ok: false as const, error: phoneErr };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Fetch existing bank_details_json to preserve bank and other details
    const { data: vendor, error: fetchErr } = await supabaseAdmin
      .from("vendors")
      .select("id, bank_details_json")
      .eq("id", data.vendor_id)
      .single();

    if (fetchErr || !vendor) {
      return { ok: false as const, error: "Vendor record not found" };
    }

    const existingDetails = (vendor.bank_details_json as any) || {};
    const updatedDetails = {
      ...existingDetails,
      email: data.email.trim(),
      phone: data.phone.trim(),
      contact_person:
        data.contact_person !== undefined
          ? data.contact_person?.trim() || null
          : existingDetails.contact_person || null,
    };

    const { error: updateErr } = await supabaseAdmin
      .from("vendors")
      .update({
        bank_details_json: updatedDetails,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.vendor_id);

    if (updateErr) return { ok: false as const, error: updateErr.message };

    return { ok: true as const, updatedDetails };
  });

export const getVendorHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { vendor_id: string }) => input)
  .handler(async ({ data, context }) => {
    const { held } = await rolesOf(context);
    const d = deny(
      held,
      [
        "admin",
        "evp",
        "procurement_officer",
        "procurement_executive",
        "purchase_committee",
        "finance",
        "auditor",
        "corporate_office",
      ],
      "view vendor history",
    );
    if (d) return d;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [
      { data: vendor },
      { data: pos },
      { data: invoices },
      { data: payments },
      { data: rfqInvites },
      { data: quoteLines },
      { data: evaluations },
      { data: ratings },
    ] = await Promise.all([
      supabaseAdmin.from("vendors").select("*").eq("id", data.vendor_id).maybeSingle(),
      supabaseAdmin
        .from("purchase_orders")
        .select("*, purchase_requisitions(pr_number, scope, category)")
        .eq("vendor_id", data.vendor_id)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("invoices")
        .select("*, purchase_orders(po_number)")
        .eq("vendor_id", data.vendor_id)
        .order("created_at", { ascending: false }),
      supabaseAdmin.from("payments").select("*"),
      supabaseAdmin
        .from("rfq_vendors")
        .select("*, rfqs(rfq_number, status, created_at)")
        .eq("vendor_id", data.vendor_id)
        .order("sent_at", { ascending: false }),
      supabaseAdmin
        .from("quotation_lines")
        .select("id, rfq_id, total_price")
        .eq("vendor_id", data.vendor_id),
      supabaseAdmin
        .from("vendor_evaluations")
        .select("*")
        .eq("vendor_id", data.vendor_id)
        .order("decided_at", { ascending: false })
        .limit(1),
      supabaseAdmin
        .from("vendor_ratings")
        .select("*")
        .eq("vendor_id", data.vendor_id)
        .order("created_at", { ascending: false })
        .limit(1),
    ]);

    if (!vendor) return { ok: false as const, error: "Vendor not found." };

    const payByInvoice = new Map<string, any>();
    for (const p of payments ?? []) {
      if (p.invoice_id) payByInvoice.set(p.invoice_id, p);
    }

    const quoteTotalByRfq = new Map<string, number>();
    for (const q of quoteLines ?? []) {
      quoteTotalByRfq.set(
        q.rfq_id,
        (quoteTotalByRfq.get(q.rfq_id) ?? 0) + Number(q.total_price || 0),
      );
    }

    const enrichedInvoices = (invoices ?? []).map((inv: any) => {
      const pay = payByInvoice.get(inv.id);
      return {
        ...inv,
        payment_ref: pay?.utr_number || pay?.reference_number || "—",
        paid_at: pay?.paid_at || pay?.created_at || null,
      };
    });

    const enrichedRfqs = (rfqInvites ?? []).map((rv: any) => ({
      ...rv,
      quoted_total: quoteTotalByRfq.get(rv.rfq_id) ?? null,
    }));

    const totalPoValue = (pos ?? []).reduce((s: number, p: any) => s + Number(p.total_amount || 0), 0);
    const totalInvoicedValue = enrichedInvoices.reduce(
      (s: number, i: any) => s + Number(i.invoice_amount || 0),
      0,
    );
    const totalPaidValue = enrichedInvoices
      .filter((i: any) => i.match_status === "paid")
      .reduce((s: number, i: any) => s + Number(i.approved_amount ?? i.invoice_amount ?? 0), 0);

    return {
      ok: true as const,
      vendor,
      pos: pos ?? [],
      invoices: enrichedInvoices,
      rfqs: enrichedRfqs,
      latestEvaluation: evaluations?.[0] ?? null,
      latestRating: ratings?.[0] ?? null,
      summary: {
        totalPos: (pos ?? []).length,
        totalPoValue,
        totalInvoices: enrichedInvoices.length,
        totalInvoicedValue,
        totalPaidValue,
        totalRfqsInvited: enrichedRfqs.length,
        totalQuotesSubmitted: enrichedRfqs.filter((r: any) => r.response_received_at || r.quoted_total !== null).length,
      },
    };
  });
