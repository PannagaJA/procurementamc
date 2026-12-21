import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const PROOF_MARKER_RE = /\n?\[PROOF_URL:(https?:\/\/[^\]]+)\]/i;

export function parseTicketNote(raw?: string | null): { text: string; proofUrl: string | null } {
  const s = String(raw ?? "");
  const match = s.match(PROOF_MARKER_RE);
  const proofUrl = match ? match[1] : null;
  const text = s.replace(PROOF_MARKER_RE, "").trim();
  return { text, proofUrl };
}

function formatNoteWithProof(note: string, proofUrl: string | null): string {
  const clean = note.trim();
  return proofUrl ? `${clean}\n[PROOF_URL:${proofUrl}]` : clean;
}

export const listAdminTickets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: {
      status?: string;
      priority?: string;
      department?: string;
      search?: string;
      category?: string;
      page?: number;
      pageSize?: number;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (
      !held.includes("admin") &&
      !held.includes("procurement_officer") &&
      !held.includes("principal") &&
      !held.includes("principle") &&
      !held.includes("auditor") &&
      !held.includes("corporate_office")
    ) {
      return { ok: false as const, error: "Forbidden", tickets: [], count: 0, stats: null };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = (supabaseAdmin || db) as any;

    let query = adminDb
      .from("tickets")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false });

    const status = data.status || "open";
    if (status === "open") {
      query = query
        .neq("status", "pending_principal")
        .neq("status", "procure-rejected")
        .neq("status", "service-rejected")
        .neq("status", "completed")
        .neq("status", "procure-completed");
    } else if (status !== "all") {
      query = query.eq("status", status);
    }
    if (data.priority && data.priority !== "all") {
      query = query.eq("priority", data.priority);
    }
    if (data.department && data.department.trim() !== "") {
      query = query.ilike("department", `%${data.department.trim()}%`);
    }
    const searchTerm = String(data.search || "").trim();
    if (searchTerm !== "") {
      const esc = searchTerm.replace(/%/g, "\\%").replace(/,/g, "");
      query = query.or(
        `ticket_number.ilike.%${esc}%,name.ilike.%${esc}%,email.ilike.%${esc}%,issue_description.ilike.%${esc}%`,
      );
    }
    if (data.category && data.category !== "all") {
      query = query.eq("issue_category", data.category);
    }

    const page = Math.max(1, Number(data.page || 1));
    const pageSize = Math.max(1, Math.min(100, Number(data.pageSize || 10)));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    query = query.range(from, to);

    const [{ data: rows, error, count }, { data: allStatuses }] = await Promise.all([
      query,
      adminDb.from("tickets").select("status"),
    ]);

    if (error) return { ok: false as const, error: error.message, tickets: [], count: 0, stats: null };

    const list = allStatuses || [];
    const stats = {
      total: list.length,
      pending: list.filter((t: any) => t.status === "pending" || t.status === "pending_principal").length,
      inProgress: list.filter((t: any) => t.status === "in-progress").length,
      waitingForUser: list.filter((t: any) => t.status === "waiting-for-user").length,
      resolved: list.filter((t: any) => t.status === "resolved" || t.status === "completed").length,
    };

    return { ok: true as const, tickets: rows || [], count: count || 0, stats };
  });

export const listServiceUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (
      !held.includes("admin") &&
      !held.includes("procurement_officer") &&
      !held.includes("principal") &&
      !held.includes("auditor")
    ) {
      return { ok: false as const, error: "Forbidden", users: [] };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = (supabaseAdmin || db) as any;

    const [{ data: roleRows }, { data: profiles }, { data: depts }, { data: openTickets }] =
      await Promise.all([
        adminDb.from("user_roles").select("user_id, role, department_id").eq("role", "service"),
        adminDb.from("profiles").select("id, full_name, email"),
        adminDb.from("departments").select("id, name"),
        adminDb
          .from("tickets")
          .select("id, assigned_to, status")
          .not("assigned_to", "is", null)
          .not("status", "in", "(completed,resolved,procure-rejected,service-rejected)"),
      ]);

    const profileMap = new Map<string, any>((profiles ?? []).map((p: any) => [p.id, p]));
    const deptMap = new Map<string, string>((depts ?? []).map((d: any) => [d.id, d.name]));
    const openCountMap = new Map<string, number>();
    for (const t of openTickets ?? []) {
      if (t.assigned_to) {
        openCountMap.set(t.assigned_to, (openCountMap.get(t.assigned_to) || 0) + 1);
      }
    }

    const seen = new Set<string>();
    const users = (roleRows ?? [])
      .filter((r: any) => {
        if (!r.user_id || seen.has(r.user_id)) return false;
        seen.add(r.user_id);
        return true;
      })
      .map((r: any) => {
        const p = profileMap.get(r.user_id);
        return {
          id: r.user_id as string,
          full_name: p?.full_name || p?.email || "Service Staff",
          email: p?.email || "",
          department_id: (r.department_id as string) || null,
          department_name: r.department_id ? deptMap.get(r.department_id) || "Service" : "Service",
          open_tickets: openCountMap.get(r.user_id) || 0,
        };
      });

    return { ok: true as const, users };
  });

export const assignTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { ticket_id: string; assigned_to: string; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (!held.includes("admin") && !held.includes("procurement_officer") && !held.includes("principal")) {
      return { ok: false as const, error: "Only Admins or Procurement Officers can assign tickets to service staff." };
    }
    if (!data.ticket_id || !data.assigned_to) {
      return { ok: false as const, error: "Select a service staff member to assign this ticket." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = (supabaseAdmin || db) as any;

    const [{ data: ticket, error: tErr }, { data: assignee }, { data: assigneeRole }] =
      await Promise.all([
        adminDb
          .from("tickets")
          .select("id, ticket_number, status, assigned_to")
          .eq("id", data.ticket_id)
          .single(),
        adminDb.from("profiles").select("id, full_name, email").eq("id", data.assigned_to).single(),
        adminDb
          .from("user_roles")
          .select("role")
          .eq("user_id", data.assigned_to)
          .eq("role", "service")
          .maybeSingle(),
      ]);

    if (tErr || !ticket) return { ok: false as const, error: "Ticket not found." };
    if (!assignee || !assigneeRole) {
      return { ok: false as const, error: "Selected user does not hold the Service role." };
    }

    const nextStatus = ticket.status === "pending" ? "in-progress" : ticket.status;
    const { error: upErr } = await adminDb
      .from("tickets")
      .update({
        assigned_to: data.assigned_to,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", ticket.id);

    if (upErr) return { ok: false as const, error: upErr.message };

    const assigneeLabel = assignee.full_name || assignee.email || "Service Staff";
    const noteText = [
      `Assigned to ${assigneeLabel}${assignee.email ? ` (${assignee.email})` : ""}`,
      data.notes?.trim() ? `Instructions: ${data.notes.trim()}` : null,
    ]
      .filter(Boolean)
      .join(" — ");

    await adminDb.from("ticket_updates").insert({
      ticket_id: ticket.id,
      status_from: ticket.status,
      status_to: nextStatus,
      admin_notes: noteText,
      updated_by: context.userId,
    });

    return { ok: true as const, status: nextStatus, assigneeLabel };
  });

export const getTicketTimeline = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { ticket_id: string }) => input)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = (supabaseAdmin || db) as any;

    const { data: ticket, error: tErr } = await adminDb
      .from("tickets")
      .select("*")
      .eq("id", data.ticket_id)
      .single();
    if (tErr || !ticket) return { ok: false as const, error: "Ticket not found." };

    const canView =
      held.includes("admin") ||
      held.includes("procurement_officer") ||
      held.includes("principal") ||
      held.includes("viewer") ||
      held.includes("auditor") ||
      held.includes("hod") ||
      ticket.created_by === context.userId ||
      ticket.assigned_to === context.userId;

    if (!canView) {
      return { ok: false as const, error: "You do not have permission to view this ticket." };
    }

    const [{ data: updates }, { data: profiles }, { data: roleRows }] = await Promise.all([
      adminDb
        .from("ticket_updates")
        .select("*")
        .eq("ticket_id", ticket.id)
        .order("created_at", { ascending: true }),
      adminDb.from("profiles").select("id, full_name, email"),
      adminDb.from("user_roles").select("user_id, role"),
    ]);

    const profileMap = new Map<string, any>((profiles ?? []).map((p: any) => [p.id, p]));
    const roleMap = new Map<string, string>();
    for (const r of roleRows ?? []) {
      if (!roleMap.has(r.user_id)) roleMap.set(r.user_id, r.role);
    }

    const assignee = ticket.assigned_to ? profileMap.get(ticket.assigned_to) : null;

    const timeline = (updates ?? []).map((u: any) => {
      const actor = u.updated_by ? profileMap.get(u.updated_by) : null;
      const parsed = parseTicketNote(u.admin_notes);
      return {
        id: u.id,
        status_from: u.status_from,
        status_to: u.status_to,
        notes: parsed.text,
        proof_url: parsed.proofUrl,
        created_at: u.created_at,
        actor_name: actor?.full_name || actor?.email || "System",
        actor_email: actor?.email || "",
        actor_role: u.updated_by ? roleMap.get(u.updated_by) || "staff" : "system",
      };
    });

    return {
      ok: true as const,
      ticket: {
        ...ticket,
        assignee_name: assignee?.full_name || assignee?.email || null,
        assignee_email: assignee?.email || null,
      },
      timeline,
    };
  });

export const listMyAssignedTickets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (!held.includes("service") && !held.includes("admin")) {
      return { ok: false as const, error: "Only Service Staff can access assigned service tickets.", tickets: [] };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = (supabaseAdmin || db) as any;

    let query = adminDb.from("tickets").select("*").order("updated_at", { ascending: false });
    if (!held.includes("admin") || held.includes("service")) {
      query = query.eq("assigned_to", context.userId);
    }
    const { data: tickets, error } = await query;
    if (error) return { ok: false as const, error: error.message, tickets: [] };

    const ticketIds = (tickets ?? []).map((t: any) => t.id);
    const { data: updates } = ticketIds.length
      ? await adminDb
          .from("ticket_updates")
          .select("*")
          .in("ticket_id", ticketIds)
          .order("created_at", { ascending: true })
      : { data: [] };

    const updatesByTicket = new Map<string, any[]>();
    for (const u of updates ?? []) {
      const parsed = parseTicketNote(u.admin_notes);
      const list = updatesByTicket.get(u.ticket_id) ?? [];
      list.push({ ...u, notes: parsed.text, proof_url: parsed.proofUrl });
      updatesByTicket.set(u.ticket_id, list);
    }

    return {
      ok: true as const,
      tickets: (tickets ?? []).map((t: any) => ({
        ...t,
        updates: updatesByTicket.get(t.id) ?? [],
      })),
    };
  });

export const serviceUpdateTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: {
      ticket_id: string;
      status: "in-progress" | "waiting-for-user" | "resolved";
      notes: string;
      proof_file_base64?: string | null;
      proof_file_name?: string | null;
      proof_mime_type?: string | null;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (!held.includes("service") && !held.includes("admin")) {
      return { ok: false as const, error: "Forbidden: Service role required." };
    }

    const allowedStatuses = ["in-progress", "waiting-for-user", "resolved"];
    if (!allowedStatuses.includes(data.status)) {
      return {
        ok: false as const,
        error: "Service staff can set status to In Progress, Waiting for User, or Work Completed (Resolved).",
      };
    }

    if (!data.notes || !data.notes.trim()) {
      return { ok: false as const, error: "Please enter work progress notes." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = (supabaseAdmin || db) as any;

    const { data: ticket, error: tErr } = await adminDb
      .from("tickets")
      .select("id, ticket_number, status, assigned_to")
      .eq("id", data.ticket_id)
      .single();

    if (tErr || !ticket) return { ok: false as const, error: "Ticket not found." };
    if (ticket.assigned_to !== context.userId && !held.includes("admin")) {
      return { ok: false as const, error: "You can only update tickets assigned to you." };
    }
    if (ticket.status === "completed") {
      return { ok: false as const, error: "This ticket has already been verified and closed by Admin." };
    }
    if (data.status === "resolved" && !data.proof_file_base64) {
      return {
        ok: false as const,
        error: "Please upload Proof of Work (photo or PDF) before marking the issue as Resolved.",
      };
    }

    let proofUrl: string | null = null;
    if (data.proof_file_base64) {
      const allowedMimes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
      const mime = data.proof_mime_type || "image/jpeg";
      if (!allowedMimes.includes(mime)) {
        return { ok: false as const, error: "Proof of work must be a JPG, PNG, WebP image, or PDF." };
      }

      const rawBase64 = data.proof_file_base64.includes(",")
        ? data.proof_file_base64.split(",")[1]
        : data.proof_file_base64;
      const bytes = Buffer.from(rawBase64, "base64");
      if (bytes.byteLength > 5 * 1024 * 1024) {
        return { ok: false as const, error: "Proof of work file must be 5 MB or smaller." };
      }

      // Ensure bucket exists (idempotent)
      await adminDb.storage
        .createBucket("ticket-proofs", {
          public: true,
          fileSizeLimit: 5242880,
          allowedMimeTypes: allowedMimes,
        })
        .catch(() => {});

      const safeName = (data.proof_file_name || "proof.jpg").replace(/[^a-zA-Z0-9._-]/g, "_");
      const filePath = `${ticket.id}/${Date.now()}-${safeName}`;
      const { error: upFileErr } = await adminDb.storage
        .from("ticket-proofs")
        .upload(filePath, bytes, { contentType: mime, upsert: true });

      if (upFileErr) {
        return { ok: false as const, error: `Failed to upload proof: ${upFileErr.message}` };
      }

      const { data: pub } = adminDb.storage.from("ticket-proofs").getPublicUrl(filePath);
      proofUrl = pub?.publicUrl || null;
    }

    const { error: upErr } = await adminDb
      .from("tickets")
      .update({
        status: data.status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", ticket.id);

    if (upErr) return { ok: false as const, error: upErr.message };

    await adminDb.from("ticket_updates").insert({
      ticket_id: ticket.id,
      status_from: ticket.status,
      status_to: data.status,
      admin_notes: formatNoteWithProof(data.notes, proofUrl),
      updated_by: context.userId,
    });

    return { ok: true as const, status: data.status, proofUrl };
  });

export const adminCloseOrUpdateTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { ticket_id: string; status: string; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const roles = await getCallerRoles(db, context.userId);
    const held = roles.map((r) => r.role);

    if (!held.includes("admin") && !held.includes("procurement_officer")) {
      return { ok: false as const, error: "Only Admins or Procurement Officers can update or close tickets." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const adminDb = (supabaseAdmin || db) as any;

    const { data: ticket, error: tErr } = await adminDb
      .from("tickets")
      .select("id, status")
      .eq("id", data.ticket_id)
      .single();
    if (tErr || !ticket) return { ok: false as const, error: "Ticket not found." };

    const { error: upErr } = await adminDb
      .from("tickets")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", ticket.id);
    if (upErr) return { ok: false as const, error: upErr.message };

    await adminDb.from("ticket_updates").insert({
      ticket_id: ticket.id,
      status_from: ticket.status,
      status_to: data.status,
      admin_notes: (data.notes || "").trim() || `Status updated to ${data.status}`,
      updated_by: context.userId,
    });

    return { ok: true as const, status: data.status };
  });
