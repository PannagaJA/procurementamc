/** Comprehensive Procurement Reports & Excel Export server functions (EVP, Admin, Procurement Officer). */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ReportFilterInput = {
  fromDate?: string | null;
  toDate?: string | null;
};

export const getProcurementReportData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input?: ReportFilterInput) => input ?? {})
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const held = (await getCallerRoles(db, context.userId)).map((r) => r.role);

    if (
      !["admin", "evp", "procurement_officer", "auditor", "corporate_office"].some((r) =>
        held.includes(r),
      )
    ) {
      return {
        ok: false as const,
        error: "Only EVP, Procurement Officer, and Admin can access procurement reports.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const fromIso = data?.fromDate ? `${data.fromDate}T00:00:00.000Z` : null;
    const toIso = data?.toDate ? `${data.toDate}T23:59:59.999Z` : null;

    const applyRange = (q: any) => {
      let out = q;
      if (fromIso) out = out.gte("created_at", fromIso);
      if (toIso) out = out.lte("created_at", toIso);
      return out.order("created_at", { ascending: false });
    };

    const [
      { data: prs },
      { data: rfqs },
      { data: css },
      { data: pos },
      { data: grns },
      { data: invoices },
      { data: payments },
      { data: emergency },
      { data: vendors },
    ] = await Promise.all([
      applyRange(
        supabaseAdmin
          .from("purchase_requisitions")
          .select("*, departments(name)"),
      ),
      applyRange(
        supabaseAdmin
          .from("rfqs")
          .select("*, purchase_requisitions(pr_number), rfq_vendors(id), quotation_lines(id)"),
      ),
      applyRange(
        supabaseAdmin
          .from("comparative_statements")
          .select("*, rfqs(rfq_number)"),
      ),
      applyRange(
        supabaseAdmin
          .from("purchase_orders")
          .select("*, vendors(name), purchase_requisitions(pr_number)"),
      ),
      applyRange(
        supabaseAdmin
          .from("grns")
          .select("*, purchase_orders(po_number)"),
      ),
      applyRange(
        supabaseAdmin
          .from("invoices")
          .select("*, vendors(name), purchase_orders(po_number)"),
      ),
      supabaseAdmin.from("payments").select("*"),
      applyRange(
        supabaseAdmin
          .from("emergency_procurements")
          .select("*, departments(name)"),
      ),
      supabaseAdmin.from("vendors").select("*").order("created_at", { ascending: false }),
    ]);

    const vendorNameMap = new Map<string, string>();
    for (const v of vendors ?? []) vendorNameMap.set(v.id, v.name);

    const paymentByInvoice = new Map<string, any>();
    for (const p of payments ?? []) {
      if (p.invoice_id) paymentByInvoice.set(p.invoice_id, p);
    }

    const enrichedCss = (css ?? []).map((c: any) => ({
      ...c,
      recommended_vendor_name: c.recommended_vendor_id
        ? (vendorNameMap.get(c.recommended_vendor_id) ?? "—")
        : "—",
    }));

    const enrichedInvoices = (invoices ?? []).map((inv: any) => {
      const pay = paymentByInvoice.get(inv.id);
      return {
        ...inv,
        payment_ref: pay?.utr_number || pay?.reference_number || "—",
        paid_at: pay?.paid_at || pay?.created_at || null,
      };
    });

    return {
      ok: true as const,
      prs: prs ?? [],
      rfqs: rfqs ?? [],
      css: enrichedCss,
      pos: pos ?? [],
      grns: grns ?? [],
      invoices: enrichedInvoices,
      emergency: emergency ?? [],
      vendors: vendors ?? [],
    };
  });
