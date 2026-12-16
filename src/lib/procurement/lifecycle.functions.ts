/** Single batched server call to fetch the end-to-end lifecycle of a Purchase Requisition. */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getPrLifecycle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { pr_id: string }) => input)
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = supabaseAdmin as any;

    const [{ data: pr }, { data: rfq }, { data: cs }, { data: po }] = await Promise.all([
      adminDb.from("purchase_requisitions").select("*").eq("id", data.pr_id).maybeSingle(),
      adminDb
        .from("rfqs")
        .select("id, rfq_number, status, created_at")
        .eq("pr_id", data.pr_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      adminDb
        .from("comparative_statements")
        .select("id, cs_number, status, approved_at, created_at")
        .eq("pr_id", data.pr_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      adminDb
        .from("purchase_orders")
        .select("id, po_number, status, issued_at, approved_at, closed_at, created_at")
        .eq("pr_id", data.pr_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (!pr) return { ok: false as const, error: "Requisition not found." };

    let grn: any = null;
    let invoice: any = null;
    if (po?.id) {
      const [{ data: grnRow }, { data: invRow }] = await Promise.all([
        adminDb
          .from("grns")
          .select("id, grn_number, status, created_at")
          .eq("po_id", po.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        adminDb
          .from("invoices")
          .select("id, invoice_number, match_status, created_at")
          .eq("po_id", po.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      grn = grnRow;
      invoice = invRow;
    }

    return { ok: true as const, pr, linked: { rfq, cs, po, grn, invoice } };
  });
