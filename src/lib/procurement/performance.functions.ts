/** User performance & SLA tracking server functions (EVP & Admin). */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { poApprovalTarget, TARGETS } from "@/lib/procurement/turnaround";

export type UserPerformanceRow = {
  userId: string;
  fullName: string;
  email: string;
  roles: string[];
  departmentName: string | null;
  prApproved: number;
  poApproved: number;
  csApproved: number;
  rejectedCount: number;
  totalActions: number;
  avgTurnaroundDays: number | null;
  onTimeRate: number | null;
  pendingCount: number;
  overdueCount: number;
};

function workingDaysBetween(startIso: string | null | undefined, endIso: string | null | undefined): number {
  if (!startIso || !endIso) return 0;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) return 0;
  let days = 0;
  const cur = new Date(start);
  while (cur < end) {
    cur.setDate(cur.getDate() + 1);
    if (cur <= end && cur.getDay() !== 0 && cur.getDay() !== 6) days++;
  }
  return days;
}

export const getUserPerformanceMatrix = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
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
        error: "Only EVP, Procurement Officer, and Admin can view user performance tracking.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const nowIso = new Date().toISOString();

    const [
      { data: roleRows },
      { data: profileRows },
      { data: deptRows },
      { data: prApprovals },
      { data: prs },
      { data: pos },
      { data: css },
    ] = await Promise.all([
      supabaseAdmin.from("user_roles").select("user_id, role, department_id"),
      supabaseAdmin.from("profiles").select("id, full_name, email"),
      supabaseAdmin.from("departments").select("id, name"),
      supabaseAdmin
        .from("pr_approvals")
        .select("pr_id, approver_id, decision, decided_at")
        .in("decision", ["approved", "rejected"]),
      supabaseAdmin
        .from("purchase_requisitions")
        .select("id, status, current_approver_role, department_id, created_at"),
      supabaseAdmin
        .from("purchase_orders")
        .select("id, status, current_approver_role, approved_by, approved_at, created_at"),
      supabaseAdmin
        .from("comparative_statements")
        .select("id, status, approved_by, approved_at, created_at"),
    ]);

    const deptMap = new Map<string, string>();
    for (const d of deptRows ?? []) deptMap.set(d.id, d.name);

    const profileMap = new Map<string, { full_name: string; email: string }>();
    for (const p of profileRows ?? []) {
      profileMap.set(p.id, {
        full_name: p.full_name || p.email || "Unknown User",
        email: p.email || "",
      });
    }

    const prCreatedMap = new Map<string, string>();
    for (const p of prs ?? []) prCreatedMap.set(p.id, p.created_at);
    const poCreatedMap = new Map<string, string>();
    for (const p of pos ?? []) poCreatedMap.set(p.id, p.created_at);
    const csCreatedMap = new Map<string, string>();
    for (const c of css ?? []) csCreatedMap.set(c.id, c.created_at);

    // Group roles per user
    const userRolesMap = new Map<string, { roles: Set<string>; deptId: string | null }>();
    for (const r of roleRows ?? []) {
      if (!r.user_id) continue;
      if (!userRolesMap.has(r.user_id)) {
        userRolesMap.set(r.user_id, { roles: new Set(), deptId: r.department_id ?? null });
      }
      const entry = userRolesMap.get(r.user_id)!;
      entry.roles.add(r.role);
      if (!entry.deptId && r.department_id) entry.deptId = r.department_id;
    }

    // Open/pending items by role
    const openPrs = (prs ?? []).filter((p: any) =>
      ["submitted", "under_review", "escalated_to_evp"].includes(p.status),
    );
    const openPos = (pos ?? []).filter((p: any) => p.status === "pending_approval");

    const rows: UserPerformanceRow[] = [];

    for (const [userId, meta] of userRolesMap.entries()) {
      const roles = Array.from(meta.roles);
      // Skip pure viewers with no procurement activity
      const profile = profileMap.get(userId) ?? { full_name: "Unknown User", email: "" };

      let prApproved = 0;
      let poApproved = 0;
      let csApproved = 0;
      let rejectedCount = 0;
      const turnaroundDays: number[] = [];
      let onTimeCount = 0;

      for (const a of prApprovals ?? []) {
        if (a.approver_id !== userId) continue;
        if (a.decision === "rejected") rejectedCount++;
        else prApproved++;
        const start = prCreatedMap.get(a.pr_id);
        const end = a.decided_at;
        const days = workingDaysBetween(start, end);
        turnaroundDays.push(days);
        if (days <= TARGETS.prApproval) onTimeCount++;
      }

      for (const po of pos ?? []) {
        if (po.approved_by !== userId) continue;
        if (po.status === "rejected") rejectedCount++;
        else poApproved++;
        const days = workingDaysBetween(po.created_at, po.approved_at);
        turnaroundDays.push(days);
        if (days <= poApprovalTarget(po.current_approver_role)) onTimeCount++;
      }

      for (const cs of css ?? []) {
        if (cs.approved_by !== userId) continue;
        if (cs.status === "rejected") rejectedCount++;
        else csApproved++;
        const days = workingDaysBetween(cs.created_at, cs.approved_at);
        turnaroundDays.push(days);
        if (days <= TARGETS.prApproval) onTimeCount++;
      }

      // Pending & overdue queue for this user's roles
      let pendingCount = 0;
      let overdueCount = 0;
      for (const pr of openPrs) {
        const targetRole = pr.status === "escalated_to_evp" ? "evp" : pr.current_approver_role;
        if (!targetRole || !roles.includes(targetRole)) continue;
        if (targetRole === "hod" && meta.deptId && pr.department_id !== meta.deptId) continue;
        pendingCount++;
        if (workingDaysBetween(pr.created_at, nowIso) > TARGETS.prApproval) overdueCount++;
      }
      for (const po of openPos) {
        if (!po.current_approver_role || !roles.includes(po.current_approver_role)) continue;
        pendingCount++;
        if (workingDaysBetween(po.created_at, nowIso) > poApprovalTarget(po.current_approver_role)) {
          overdueCount++;
        }
      }

      const totalActions = prApproved + poApproved + csApproved + rejectedCount;
      const avgTurnaroundDays =
        turnaroundDays.length > 0
          ? Math.round((turnaroundDays.reduce((s, d) => s + d, 0) / turnaroundDays.length) * 10) / 10
          : null;
      const slaDenominator = turnaroundDays.length + overdueCount;
      const onTimeRate =
        slaDenominator > 0 ? Math.round((onTimeCount / slaDenominator) * 100) : null;

      rows.push({
        userId,
        fullName: profile.full_name,
        email: profile.email,
        roles,
        departmentName: meta.deptId ? (deptMap.get(meta.deptId) ?? null) : null,
        prApproved,
        poApproved,
        csApproved,
        rejectedCount,
        totalActions,
        avgTurnaroundDays,
        onTimeRate,
        pendingCount,
        overdueCount,
      });
    }

    rows.sort((a, b) => b.totalActions - a.totalActions || a.fullName.localeCompare(b.fullName));

    return { ok: true as const, rows };
  });
