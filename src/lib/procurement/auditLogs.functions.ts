/** Unified System Audit Logs server function (Admin, EVP, Auditor, Corporate Office). */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type AuditLogEntry = {
  id: string;
  timestamp: string;
  module:
    | "PR"
    | "RFQ"
    | "CS"
    | "PO"
    | "GRN"
    | "Invoice"
    | "Payment"
    | "Emergency"
    | "Vendor"
    | "System";
  action: string;
  documentNumber: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  details: string;
};

export type AuditLogFilterInput = {
  fromDate?: string | null;
  toDate?: string | null;
};

export const getSystemAuditLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input?: AuditLogFilterInput) => input ?? {})
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const held = (await getCallerRoles(db, context.userId)).map((r) => r.role);

    if (!["admin", "evp", "auditor", "corporate_office"].some((r) => held.includes(r))) {
      return {
        ok: false as const,
        error: "Only Admin and EVP can view full system audit logs.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = supabaseAdmin as any;

    const fromMs = data?.fromDate ? new Date(`${data.fromDate}T00:00:00.000Z`).getTime() : null;
    const toMs = data?.toDate ? new Date(`${data.toDate}T23:59:59.999Z`).getTime() : null;

    const [
      { data: profiles },
      { data: prApprovals },
      { data: prs },
      { data: rfqs },
      { data: css },
      { data: pos },
      { data: amendments },
      { data: grns },
      { data: invoices },
      { data: payments },
      { data: emergency },
      { data: vendorEvals },
      { data: vendorBlacklist },
      { data: rawAuditLogs },
      { data: vendors },
    ] = await Promise.all([
      adminDb.from("profiles").select("id, full_name, email"),
      adminDb
        .from("pr_approvals")
        .select("id, pr_id, stage, approver_role, approver_id, decision, remarks, decided_at"),
      adminDb
        .from("purchase_requisitions")
        .select("id, pr_number, category, estimated_value, status, requested_by, created_at"),
      adminDb.from("rfqs").select("id, rfq_number, status, created_by, created_at"),
      adminDb
        .from("comparative_statements")
        .select(
          "id, cs_number, status, recommended_total, prepared_by, approved_by, approved_at, rejection_remarks, created_at",
        ),
      adminDb.from("purchase_orders").select("*"),
      adminDb.from("po_amendments").select("*"),
      adminDb.from("grns").select("*"),
      adminDb.from("invoices").select("*"),
      adminDb.from("payments").select("*"),
      adminDb.from("emergency_procurements").select("*"),
      adminDb.from("vendor_evaluations").select("*"),
      adminDb.from("vendor_blacklist").select("*"),
      adminDb.from("audit_logs").select("*").limit(500),
      adminDb.from("vendors").select("id, name"),
    ]);

    const vendorName = new Map<string, string>();
    for (const v of vendors ?? []) vendorName.set(v.id, v.name);

    const userMap = new Map<string, { name: string; email: string }>();
    for (const p of profiles ?? []) {
      userMap.set(p.id, {
        name: p.full_name || p.email || "System User",
        email: p.email || "",
      });
    }
    const actor = (uid?: string | null) => {
      if (!uid) return { name: "System", email: "" };
      return userMap.get(uid) ?? { name: uid.slice(0, 8), email: "" };
    };

    const prNumberMap = new Map<string, string>();
    for (const p of prs ?? []) {
      if (p.id && p.pr_number) prNumberMap.set(p.id, p.pr_number);
    }

    const invNumberMap = new Map<string, string>();
    for (const i of invoices ?? []) {
      if (i.id && i.invoice_number) invNumberMap.set(i.id, i.invoice_number);
    }

    const entries: AuditLogEntry[] = [];
    const push = (e: AuditLogEntry) => {
      if (!e.timestamp) return;
      const ms = new Date(e.timestamp).getTime();
      if (isNaN(ms)) return;
      if (fromMs !== null && ms < fromMs) return;
      if (toMs !== null && ms > toMs) return;
      entries.push(e);
    };

    for (const p of prs ?? []) {
      const a = actor(p.requested_by);
      push({
        id: `pr-create-${p.id}`,
        timestamp: p.created_at,
        module: "PR",
        action: "Created",
        documentNumber: p.pr_number || p.id,
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "Requester",
        details: `Category: ${p.category} • Est. ₹${Number(p.estimated_value || 0).toLocaleString("en-IN")}`,
      });
    }

    for (const pa of prApprovals ?? []) {
      const a = actor(pa.approver_id);
      push({
        id: `pr-app-${pa.id}`,
        timestamp: pa.decided_at,
        module: "PR",
        action:
          pa.decision === "approved"
            ? "Approved"
            : pa.decision === "rejected"
              ? "Rejected"
              : pa.decision === "returned"
                ? "Sent Back"
                : pa.decision === "resubmitted"
                  ? "Resubmitted"
                  : pa.decision === "routed"
                    ? "Routed"
                    : pa.decision || "Updated",
        documentNumber: prNumberMap.get(pa.pr_id) || pa.pr_id,
        actorName: a.name,
        actorEmail: a.email,
        actorRole: pa.approver_role || "—",
        details: pa.remarks || `Stage: ${pa.stage || "authority_approval"}`,
      });
    }

    for (const r of rfqs ?? []) {
      const a = actor(r.created_by);
      push({
        id: `rfq-${r.id}`,
        timestamp: r.created_at,
        module: "RFQ",
        action: r.status === "sent" ? "Sent" : r.status === "closed" ? "Closed" : "Created",
        documentNumber: r.rfq_number || r.id,
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "Procurement",
        details: `RFQ status: ${r.status}`,
      });
    }

    for (const c of css ?? []) {
      const prep = actor(c.prepared_by);
      push({
        id: `cs-create-${c.id}`,
        timestamp: c.created_at,
        module: "CS",
        action: "Prepared",
        documentNumber: c.cs_number || c.id,
        actorName: prep.name,
        actorEmail: prep.email,
        actorRole: "Procurement",
        details: `Recommended total: ₹${Number(c.recommended_total || 0).toLocaleString("en-IN")}`,
      });
      if (c.approved_by && c.approved_at) {
        const app = actor(c.approved_by);
        push({
          id: `cs-dec-${c.id}`,
          timestamp: c.approved_at,
          module: "CS",
          action: c.status === "rejected" ? "Rejected" : "Approved",
          documentNumber: c.cs_number || c.id,
          actorName: app.name,
          actorEmail: app.email,
          actorRole: "Approver",
          details: c.rejection_remarks || `CS ${c.status}`,
        });
      }
    }

    for (const po of pos ?? []) {
      const cr = actor(po.created_by);
      const justMatch = String(po.scope_of_supply || "").match(/Justification:\s*(.+)/i);
      const justText = justMatch?.[1]?.trim();
      push({
        id: `po-create-${po.id}`,
        timestamp: po.created_at,
        module: "PO",
        action: "Created",
        documentNumber: po.po_number || po.id,
        actorName: cr.name,
        actorEmail: cr.email,
        actorRole: "Procurement",
        details: [
          `Value: ₹${Number(po.total_value ?? po.total_amount ?? 0).toLocaleString("en-IN")}`,
          justText ? `Justification: ${justText}` : null,
        ]
          .filter(Boolean)
          .join(" • "),
      });
      if (po.approved_by && po.approved_at) {
        const app = actor(po.approved_by);
        push({
          id: `po-app-${po.id}`,
          timestamp: po.approved_at,
          module: "PO",
          action: po.status === "rejected" ? "Rejected" : "Approved",
          documentNumber: po.po_number || po.id,
          actorName: app.name,
          actorEmail: app.email,
          actorRole: "Approver",
          details: `PO status: ${po.status}`,
        });
      }
      if (po.issued_at) {
        push({
          id: `po-issue-${po.id}`,
          timestamp: po.issued_at,
          module: "PO",
          action: "Issued",
          documentNumber: po.po_number || po.id,
          actorName: cr.name,
          actorEmail: cr.email,
          actorRole: "Procurement",
          details: "Dispatched to vendor",
        });
      }
    }

    for (const am of amendments ?? []) {
      const a = actor(am.requested_by || am.approved_by);
      push({
        id: `am-${am.id}`,
        timestamp: am.approved_at || am.created_at,
        module: "PO",
        action: am.status === "approved" ? "Amended" : "Amendment Requested",
        documentNumber: am.amendment_number || am.po_id || am.id,
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "Procurement / Approver",
        details: am.reason || "PO Amendment",
      });
    }

    for (const g of grns ?? []) {
      const a = actor(g.received_by || g.verified_by || g.created_by);
      push({
        id: `grn-${g.id}`,
        timestamp: g.created_at,
        module: "GRN",
        action: g.status === "accepted" ? "Accepted" : g.status === "rejected" ? "Rejected" : "Logged",
        documentNumber: g.grn_number || g.id,
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "Stores / HOD",
        details: `Accepted value: ₹${Number(g.accepted_value || 0).toLocaleString("en-IN")}`,
      });
    }

    for (const inv of invoices ?? []) {
      const a = actor(inv.approved_by || inv.submitted_by || inv.created_by);
      push({
        id: `inv-${inv.id}`,
        timestamp: inv.created_at,
        module: "Invoice",
        action:
          inv.match_status === "on_hold"
            ? "On Hold"
            : inv.match_status === "paid"
              ? "Matched & Paid"
              : "Logged",
        documentNumber: inv.invoice_number || inv.id,
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "Finance",
        details:
          inv.hold_reason ||
          `Amount: ₹${Number(inv.invoice_amount || 0).toLocaleString("en-IN")} (${inv.match_status})`,
      });
    }

    for (const pay of payments ?? []) {
      const a = actor(pay.paid_by || pay.created_by);
      push({
        id: `pay-${pay.id}`,
        timestamp: pay.paid_at || pay.created_at,
        module: "Payment",
        action: "Paid",
        documentNumber: invNumberMap.get(pay.invoice_id) || pay.utr_number || pay.reference || "Payment",
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "Finance",
        details: `₹${Number(pay.amount || 0).toLocaleString("en-IN")} • Ref: ${pay.utr_number || pay.reference_number || pay.reference || "—"}`,
      });
    }

    for (const ep of emergency ?? []) {
      const req = actor(ep.requested_by);
      push({
        id: `ep-req-${ep.id}`,
        timestamp: ep.created_at,
        module: "Emergency",
        action: "Requested",
        documentNumber: ep.emergency_number || ep.id,
        actorName: req.name,
        actorEmail: req.email,
        actorRole: "Requester",
        details: `Est. ₹${Number(ep.estimated_cost || 0).toLocaleString("en-IN")}`,
      });
      if (ep.evp_approved_by && ep.evp_approved_at) {
        const evp = actor(ep.evp_approved_by);
        push({
          id: `ep-dec-${ep.id}`,
          timestamp: ep.evp_approved_at,
          module: "Emergency",
          action: ep.evp_approval_status === "rejected" ? "Rejected" : "Approved",
          documentNumber: ep.emergency_number || ep.id,
          actorName: evp.name,
          actorEmail: evp.email,
          actorRole: "EVP",
          details: ep.rejection_remarks || `Emergency ${ep.evp_approval_status}`,
        });
      }
    }

    for (const ve of vendorEvals ?? []) {
      const a = actor(ve.decided_by);
      push({
        id: `ve-${ve.id}`,
        timestamp: ve.decided_at,
        module: "Vendor",
        action: "Evaluated",
        documentNumber: vendorName.get(ve.vendor_id) || ve.vendor_id,
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "Committee / EVP",
        details: `Decision: ${ve.decision}${ve.notes ? ` • ${ve.notes}` : ""}`,
      });
    }

    for (const vb of vendorBlacklist ?? []) {
      const a = actor(vb.blacklisted_by);
      push({
        id: `vb-${vb.id}`,
        timestamp: vb.blacklisted_at || vb.created_at,
        module: "Vendor",
        action: "Debarred",
        documentNumber: vendorName.get(vb.vendor_id) || vb.vendor_id,
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "EVP",
        details: vb.reason || "Vendor debarred",
      });
    }

    for (const al of rawAuditLogs ?? []) {
      const a = actor(al.user_id);
      push({
        id: `sys-${al.id}`,
        timestamp: al.created_at,
        module: "System",
        action: al.action || "Event",
        documentNumber: "System",
        actorName: a.name,
        actorEmail: a.email,
        actorRole: "System",
        details: al.details ? JSON.stringify(al.details) : "System event",
      });
    }

    entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return { ok: true as const, logs: entries };
  });
