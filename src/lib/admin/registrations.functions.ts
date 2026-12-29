import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AppRole } from "./users.functions";

export interface PublicRegistrationInput {
  full_name: string;
  email: string;
  password: string;
  role: Exclude<AppRole, "admin">;
  department_id?: string | null;
}

export interface PendingRegistrationRow {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  requested_role: string;
  department_id: string | null;
  department_name: string | null;
  status: "pending" | "approved" | "rejected";
  rejection_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
}

const ALLOWED_PUBLIC_ROLES = new Set<string>([
  "principal",
  "hod",
  "faculty",
  "librarian",
  "procurement_officer",
  "procurement_executive",
  "purchase_committee",
  "stores",
  "security",
  "finance",
  "service",
  "evp",
  "chairman",
  "vice_chairman",
  "auditor",
  "corporate_office",
  "director_admin_finance",
  "requester",
  "user",
  "viewer",
]);

async function assertAdminCaller(db: any, userId: string) {
  const { getCallerRoles } = await import("@/server/procurement/roles");
  const roles = await getCallerRoles(db, userId);
  const held = roles.map((r) => r.role);
  return held.includes("admin") || held.includes("procurement_officer");
}

async function resolveDepartmentForRole(
  supabaseAdmin: any,
  role: string,
  suppliedDepartmentId?: string | null,
): Promise<string | null> {
  if (suppliedDepartmentId) return suppliedDepartmentId;

  if (role === "service") {
    const { data: existingSvcDept } = await supabaseAdmin
      .from("departments")
      .select("id")
      .ilike("name", "Service")
      .maybeSingle();
    if (existingSvcDept?.id) return existingSvcDept.id;

    const { data: createdSvcDept } = await supabaseAdmin
      .from("departments")
      .insert({ name: "Service" })
      .select("id")
      .single();
    return createdSvcDept?.id || null;
  }

  if (role !== "hod" && role !== "faculty") {
    const { data: mgmtDept } = await supabaseAdmin
      .from("departments")
      .select("id")
      .ilike("name", "%management%")
      .limit(1)
      .maybeSingle();
    return mgmtDept?.id || null;
  }

  return null;
}

export const getPublicDepartments = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("departments")
    .select("id, name")
    .order("name", { ascending: true });

  if (error) {
    return { ok: false as const, error: error.message, departments: [] as { id: string; name: string }[] };
  }

  return {
    ok: true as const,
    departments: (data || []) as { id: string; name: string }[],
  };
});

export const submitPublicRegistration = createServerFn({ method: "POST" })
  .validator((input: PublicRegistrationInput) => input)
  .handler(async ({ data }) => {
    const fullName = (data.full_name || "").trim();
    const email = (data.email || "").trim().toLowerCase();
    const password = data.password || "";
    const role = (data.role || "").trim();
    const departmentId = data.department_id || null;

    if (fullName.length < 2 || fullName.length > 100) {
      return { ok: false as const, error: "Full name must be between 2 and 100 characters." };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false as const, error: "Please enter a valid email address." };
    }
    if (password.length < 6 || password.length > 100) {
      return { ok: false as const, error: "Password must be at least 6 characters." };
    }
    if (role === "admin" || !ALLOWED_PUBLIC_ROLES.has(role)) {
      return { ok: false as const, error: "Selected role is not permitted for public registration." };
    }
    if ((role === "hod" || role === "faculty") && !departmentId) {
      return { ok: false as const, error: "Please select a department for HOD or Faculty roles." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Create auth user without assigning any role in user_roles yet
    const { data: authUser, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
      },
    });

    if (authError) {
      const msg = authError.message.toLowerCase().includes("already")
        ? "This email is already registered. Please sign in or contact an administrator."
        : authError.message;
      return { ok: false as const, error: msg };
    }

    const newUserId = authUser.user.id;

    // Ensure profile exists
    await supabaseAdmin.from("profiles").upsert({
      id: newUserId,
      email,
      full_name: fullName,
      updated_at: new Date().toISOString(),
    });

    const resolvedDeptId = await resolveDepartmentForRole(supabaseAdmin, role, departmentId);

    const { error: regError } = await (supabaseAdmin as any)
      .from("pending_user_registrations")
      .insert({
        user_id: newUserId,
        full_name: fullName,
        email,
        requested_role: role,
        department_id: resolvedDeptId,
        status: "pending",
      });

    if (regError) {
      return { ok: false as const, error: regError.message };
    }

    return { ok: true as const };
  });

export const getPendingRegistrationsCount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const canManage = await assertAdminCaller(context.supabase, context.userId);
    if (!canManage) {
      return { ok: false as const, count: 0 };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count, error } = await (supabaseAdmin as any)
      .from("pending_user_registrations")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");

    if (error) {
      return { ok: false as const, count: 0 };
    }

    return { ok: true as const, count: count || 0 };
  });

export const getPendingRegistrations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: { search?: string; role?: string; departmentId?: string; page?: number; pageSize?: number }) => input,
  )
  .handler(async ({ data, context }) => {
    const canManage = await assertAdminCaller(context.supabase, context.userId);
    if (!canManage) {
      return {
        ok: false as const,
        error: "Forbidden: Administrator access required.",
        rows: [] as PendingRegistrationRow[],
        total: 0,
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const page = Math.max(1, data.page || 1);
    const pageSize = Math.min(100, Math.max(1, data.pageSize || 15));
    const search = (data.search || "").trim();
    const roleFilter = (data.role || "").trim();
    const departmentFilter = (data.departmentId || "").trim();

    let matchingDeptIds: string[] = [];
    if (search) {
      const { data: matchingDepts } = await supabaseAdmin
        .from("departments")
        .select("id")
        .ilike("name", `%${search}%`);
      matchingDeptIds = (matchingDepts || []).map((d: any) => d.id);
    }

    let query = (supabaseAdmin as any)
      .from("pending_user_registrations")
      .select("*, departments(id, name)", { count: "exact" })
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (roleFilter) {
      query = query.eq("requested_role", roleFilter);
    }

    if (departmentFilter) {
      query = query.eq("department_id", departmentFilter);
    }

    if (search) {
      const safe = search.replace(/[,()]/g, " ").trim();
      const orClauses = [
        `full_name.ilike.%${safe}%`,
        `email.ilike.%${safe}%`,
        `requested_role.ilike.%${safe}%`,
      ];
      if (matchingDeptIds.length > 0) {
        orClauses.push(`department_id.in.(${matchingDeptIds.join(",")})`);
      }
      query = query.or(orClauses.join(","));
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const { data: rows, count, error } = await query.range(from, to);

    if (error) {
      return {
        ok: false as const,
        error: error.message,
        rows: [] as PendingRegistrationRow[],
        total: 0,
      };
    }

    const formatted: PendingRegistrationRow[] = (rows || []).map((r: any) => ({
      id: r.id,
      user_id: r.user_id,
      full_name: r.full_name,
      email: r.email,
      requested_role: r.requested_role,
      department_id: r.department_id,
      department_name: r.departments?.name || null,
      status: r.status,
      rejection_reason: r.rejection_reason,
      reviewed_at: r.reviewed_at,
      created_at: r.created_at,
    }));

    return {
      ok: true as const,
      rows: formatted,
      total: count || 0,
    };
  });

export const approvePendingRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { registrationId: string }) => input)
  .handler(async ({ data, context }) => {
    const canManage = await assertAdminCaller(context.supabase, context.userId);
    if (!canManage) {
      return { ok: false as const, error: "Forbidden: Administrator access required." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: reg, error: fetchError } = await (supabaseAdmin as any)
      .from("pending_user_registrations")
      .select("*")
      .eq("id", data.registrationId)
      .maybeSingle();

    if (fetchError || !reg) {
      return { ok: false as const, error: fetchError?.message || "Registration record not found." };
    }
    if (reg.status !== "pending") {
      return { ok: false as const, error: `Registration is already ${reg.status}.` };
    }
    if (reg.requested_role === "admin") {
      return { ok: false as const, error: "Admin role cannot be granted via self-registration." };
    }

    const resolvedDeptId = await resolveDepartmentForRole(
      supabaseAdmin,
      reg.requested_role,
      reg.department_id,
    );

    // Clear any stale roles and grant the requested role & department
    await (supabaseAdmin as any).from("user_roles").delete().eq("user_id", reg.user_id);

    const { error: roleError } = await (supabaseAdmin as any).from("user_roles").insert({
      user_id: reg.user_id,
      role: reg.requested_role,
      department_id: resolvedDeptId,
    });

    if (roleError) {
      return { ok: false as const, error: `Failed to assign role: ${roleError.message}` };
    }

    const { error: updateError } = await (supabaseAdmin as any)
      .from("pending_user_registrations")
      .update({
        status: "approved",
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", data.registrationId);

    if (updateError) {
      return { ok: false as const, error: updateError.message };
    }

    return { ok: true as const };
  });

export const rejectPendingRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { registrationId: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const canManage = await assertAdminCaller(context.supabase, context.userId);
    if (!canManage) {
      return { ok: false as const, error: "Forbidden: Administrator access required." };
    }

    const reason = (data.reason || "").trim();
    if (!reason) {
      return { ok: false as const, error: "Please provide a reason for rejection." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: reg, error: fetchError } = await (supabaseAdmin as any)
      .from("pending_user_registrations")
      .select("id, status")
      .eq("id", data.registrationId)
      .maybeSingle();

    if (fetchError || !reg) {
      return { ok: false as const, error: fetchError?.message || "Registration record not found." };
    }
    if (reg.status !== "pending") {
      return { ok: false as const, error: `Registration is already ${reg.status}.` };
    }

    const { error: updateError } = await (supabaseAdmin as any)
      .from("pending_user_registrations")
      .update({
        status: "rejected",
        rejection_reason: reason,
        reviewed_by: context.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", data.registrationId);

    if (updateError) {
      return { ok: false as const, error: updateError.message };
    }

    return { ok: true as const };
  });
