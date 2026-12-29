-- Public self-registration queue pending administrator approval.
-- Users registered via /register are held here with status='pending' and receive no user_roles until approved.

create table if not exists public.pending_user_registrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  requested_role text not null,
  department_id uuid references public.departments(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_pending_user_registrations_status_created
  on public.pending_user_registrations (status, created_at desc);

create index if not exists idx_pending_user_registrations_user_id
  on public.pending_user_registrations (user_id);

alter table public.pending_user_registrations enable row level security;

drop policy if exists "pending_registrations_admin_select" on public.pending_user_registrations;
create policy "pending_registrations_admin_select"
  on public.pending_user_registrations for select
  to authenticated
  using (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    or public.has_role(auth.uid(), 'procurement_officer'::public.app_role)
  );
