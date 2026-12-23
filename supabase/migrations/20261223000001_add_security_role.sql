-- Add dedicated Gate Security role (SOP §8.6) and grant RLS access for Delivery Challans & Security Inward verification.
-- Note: ALTER TYPE ADD VALUE cannot run inside a multi-statement transaction in older Postgres if referenced in the same transaction;
-- run statement 1 first if executing in a strict transaction wrapper, or run directly in Supabase SQL Editor.

ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'security';

CREATE OR REPLACE FUNCTION public.is_procurement_staff(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = _user_id
      and role::text in (
        'admin', 'super_admin', 'evp', 'director_admin_finance', 'purchase_committee',
        'principal', 'principle', 'procurement_officer', 'procurement_executive',
        'finance', 'stores', 'security', 'auditor'
      )
  )
$$;

DROP POLICY IF EXISTS "Challans insertable by stores and procurement" ON public.delivery_challans;
CREATE POLICY "Challans insertable by stores and procurement"
  ON public.delivery_challans FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'security'::public.app_role)
    OR public.has_role(auth.uid(), 'stores'::public.app_role)
    OR public.has_role(auth.uid(), 'procurement_officer'::public.app_role)
    OR public.has_role(auth.uid(), 'procurement_executive'::public.app_role)
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );

DROP POLICY IF EXISTS "GRNs updatable by stores, hod, and admin" ON public.grns;
CREATE POLICY "GRNs updatable by stores, hod, and admin"
  ON public.grns FOR UPDATE
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'security'::public.app_role)
    OR public.has_role(auth.uid(), 'stores'::public.app_role)
    OR public.has_role(auth.uid(), 'hod'::public.app_role)
    OR public.has_role(auth.uid(), 'procurement_officer'::public.app_role)
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );
