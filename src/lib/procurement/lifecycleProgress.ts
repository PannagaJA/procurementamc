/** Pure lifecycle progress mappers for all procurement modules (no DB dependency). */
import { roleLabel } from "@/lib/procurement/labels";

export type StepStatus = "done" | "current" | "rejected" | "pending";

export type TimelineStep = {
  key: string;
  label: string;
  status: StepStatus;
  detail?: string;
  timestamp?: string | null;
};

export function buildPrLifecycleSteps(
  pr: any,
  linked?: { rfq?: any; cs?: any; po?: any; grn?: any; invoice?: any },
): TimelineStep[] {
  const prStatus = String(pr?.status || "submitted");
  const approver =
    prStatus === "escalated_to_evp"
      ? "EVP"
      : pr?.current_approver_role
        ? roleLabel(pr.current_approver_role)
        : "Approver";

  const prApproved = prStatus === "approved";
  const prRejected = prStatus === "rejected";

  const rfq = linked?.rfq;
  const cs = linked?.cs;
  const po = linked?.po;
  const grn = linked?.grn;
  const inv = linked?.invoice;

  const steps: TimelineStep[] = [
    {
      key: "pr_raised",
      label: "PR Raised",
      status: "done",
      detail: pr?.pr_number || "Submitted",
      timestamp: pr?.created_at,
    },
    {
      key: "pr_approval",
      label: "PR Approval",
      status: prRejected
        ? "rejected"
        : prApproved
          ? "done"
          : "current",
      detail: prRejected
        ? "Rejected"
        : prApproved
          ? "Approved"
          : `Waiting on ${approver}`,
      timestamp: prApproved ? pr?.updated_at : null,
    },
    {
      key: "rfq",
      label: "RFQ & Quotes",
      status: rfq
        ? rfq.status === "sent" || rfq.status === "closed"
          ? "done"
          : "current"
        : prApproved
          ? "current"
          : "pending",
      detail: rfq ? `${rfq.rfq_number} (${rfq.status})` : prApproved ? "Ready for RFQ" : "Pending PR",
      timestamp: rfq?.created_at,
    },
    {
      key: "cs",
      label: "Comparative (CS)",
      status: cs
        ? cs.status === "approved"
          ? "done"
          : cs.status === "rejected"
            ? "rejected"
            : "current"
        : "pending",
      detail: cs
        ? `${cs.cs_number} (${cs.status})`
        : "Awaiting quotes",
      timestamp: cs?.approved_at || cs?.created_at,
    },
    {
      key: "po",
      label: "Purchase Order",
      status: po
        ? po.status === "issued" || po.status === "closed"
          ? "done"
          : po.status === "rejected"
            ? "rejected"
            : "current"
        : "pending",
      detail: po ? `${po.po_number} (${po.status})` : "Awaiting CS/Award",
      timestamp: po?.issued_at || po?.approved_at || po?.created_at,
    },
    {
      key: "grn",
      label: "GRN Inspection",
      status: grn
        ? grn.status === "accepted" || grn.status === "partially_accepted"
          ? "done"
          : grn.status === "rejected"
            ? "rejected"
            : "current"
        : "pending",
      detail: grn ? `${grn.grn_number} (${grn.status})` : "Awaiting delivery",
      timestamp: grn?.created_at,
    },
    {
      key: "invoice",
      label: "Invoice & Paid",
      status: inv
        ? inv.match_status === "paid"
          ? "done"
          : inv.match_status === "on_hold"
            ? "rejected"
            : "current"
        : "pending",
      detail: inv ? `${inv.invoice_number} (${inv.match_status})` : "Awaiting invoice",
      timestamp: inv?.created_at,
    },
  ];

  return steps;
}

export function buildRfqSteps(rfq: any): TimelineStep[] {
  const s = String(rfq?.status || "draft");
  const quotesCount = rfq?.quotation_lines?.length ?? 0;
  const hasCs = Boolean(rfq?.has_cs);
  return [
    { key: "created", label: "Draft Created", status: "done", timestamp: rfq?.created_at },
    {
      key: "sent",
      label: "Vendors Invited",
      status: s === "sent" || s === "closed" ? "done" : "current",
    },
    {
      key: "quotes",
      label: `Quotes (${quotesCount})`,
      status: quotesCount > 0 ? "done" : s === "sent" ? "current" : "pending",
    },
    {
      key: "cs",
      label: rfq?.is_direct ? "Award PO" : "CS / Closed",
      status: s === "closed" || hasCs ? "done" : quotesCount > 0 ? "current" : "pending",
    },
  ];
}

export function buildCsSteps(cs: any): TimelineStep[] {
  const s = String(cs?.status || "submitted");
  const role = cs?.current_approver_role ? roleLabel(cs.current_approver_role) : "Approver";
  return [
    { key: "prep", label: "CS Prepared", status: "done", timestamp: cs?.created_at },
    {
      key: "review",
      label: "Approval",
      status: s === "approved" ? "done" : s === "rejected" ? "rejected" : "current",
      detail: s === "approved" ? "Approved" : s === "rejected" ? "Rejected" : `Waiting on ${role}`,
      timestamp: cs?.approved_at,
    },
    {
      key: "po",
      label: "Ready for PO",
      status: s === "approved" ? "done" : "pending",
    },
  ];
}

export function buildPoSteps(po: any): TimelineStep[] {
  const s = String(po?.status || "pending_approval");
  const role = po?.current_approver_role ? roleLabel(po.current_approver_role) : "Approver";
  return [
    { key: "created", label: "PO Created", status: "done", timestamp: po?.created_at },
    {
      key: "approved",
      label: "Approved",
      status:
        s === "approved" || s === "issued" || s === "closed"
          ? "done"
          : s === "rejected"
            ? "rejected"
            : "current",
      detail: s === "pending_approval" ? `Waiting on ${role}` : undefined,
      timestamp: po?.approved_at,
    },
    {
      key: "issued",
      label: "Issued",
      status: s === "issued" || s === "closed" ? "done" : s === "approved" ? "current" : "pending",
      timestamp: po?.issued_at,
    },
    {
      key: "closed",
      label: "Settled & Closed",
      status: s === "closed" ? "done" : s === "issued" ? "current" : "pending",
      timestamp: po?.closed_at,
    },
  ];
}

export function buildGrnSteps(grn: any): TimelineStep[] {
  const s = String(grn?.status || "pending");
  return [
    { key: "logged", label: "Inwarded", status: "done", timestamp: grn?.created_at },
    {
      key: "inspect",
      label: "Tech Verification",
      status:
        s === "accepted" || s === "partially_accepted"
          ? "done"
          : s === "rejected"
            ? "rejected"
            : "current",
    },
    {
      key: "done",
      label: "Ready for Match",
      status: s === "accepted" || s === "partially_accepted" ? "done" : "pending",
    },
  ];
}

export function buildInvoiceSteps(inv: any): TimelineStep[] {
  const s = String(inv?.match_status || "pending");
  return [
    { key: "logged", label: "Logged", status: "done", timestamp: inv?.created_at },
    {
      key: "match",
      label: "3-Way Match",
      status:
        s === "matched" || s === "approved" || s === "paid"
          ? "done"
          : s === "on_hold"
            ? "rejected"
            : "current",
      detail: s === "on_hold" ? "On Hold" : undefined,
    },
    {
      key: "approved",
      label: "Finance Approved",
      status: s === "approved" || s === "paid" ? "done" : s === "matched" ? "current" : "pending",
    },
    {
      key: "paid",
      label: "Paid",
      status: s === "paid" ? "done" : s === "approved" ? "current" : "pending",
    },
  ];
}

export function buildEmergencySteps(ep: any): TimelineStep[] {
  const s = String(ep?.evp_approval_status || "pending");
  return [
    { key: "req", label: "Requested", status: "done", timestamp: ep?.created_at },
    {
      key: "evp",
      label: "EVP Authorisation",
      status: s === "approved" ? "done" : s === "rejected" ? "rejected" : "current",
      detail: s === "pending" ? "Waiting on EVP" : s,
      timestamp: ep?.evp_approved_at,
    },
    {
      key: "po",
      label: "Emergency PO",
      status: ep?.pr_id ? "done" : s === "approved" ? "current" : "pending",
    },
  ];
}
