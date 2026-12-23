-- Service role, Service department, ticket assignment RLS, and proof-of-work storage bucket.
-- Apply in Supabase SQL Editor.

ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'service';

INSERT INTO public.departments (name)
SELECT 'Service'
WHERE NOT EXISTS (
  SELECT 1 FROM public.departments WHERE lower(name) = 'service'
);

-- Allow assigned service staff to read tickets assigned to them (and their timeline).
DROP POLICY IF EXISTS tickets_select_scoped ON public.tickets;
CREATE POLICY tickets_select_scoped ON public.tickets FOR SELECT TO authenticated
  USING (
    created_by = auth.uid()
    OR assigned_to = auth.uid()
    OR has_role(auth.uid(), 'admin')
    OR has_role(auth.uid(), 'procurement_officer')
    OR has_role(auth.uid(), 'principal')
    OR has_role(auth.uid(), 'viewer')
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.departments d ON d.id = ur.department_id
      WHERE ur.user_id = auth.uid() AND ur.role = 'hod' AND d.name = tickets.department
    )
  );

-- Public bucket for service proof-of-work photos/PDFs (max 5MB).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ticket-proofs',
  'ticket-proofs',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Allow procurement_officer to manage departments & categories alongside admin.
DROP POLICY IF EXISTS "departments_write_admin" ON public.departments;
CREATE POLICY "departments_write_admin" ON public.departments FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

DROP POLICY IF EXISTS "departments_update_admin" ON public.departments;
CREATE POLICY "departments_update_admin" ON public.departments FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

DROP POLICY IF EXISTS "departments_delete_admin" ON public.departments;
CREATE POLICY "departments_delete_admin" ON public.departments FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

DROP POLICY IF EXISTS "categories_write_admin" ON public.categories;
CREATE POLICY "categories_write_admin" ON public.categories FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

DROP POLICY IF EXISTS "categories_update_admin" ON public.categories;
CREATE POLICY "categories_update_admin" ON public.categories FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

DROP POLICY IF EXISTS "categories_delete_admin" ON public.categories;
CREATE POLICY "categories_delete_admin" ON public.categories FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

DROP POLICY IF EXISTS "inventory_insert_auth" ON public.inventory;
CREATE POLICY "inventory_insert_auth" ON public.inventory FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

DROP POLICY IF EXISTS "inventory_update_own_or_admin" ON public.inventory;
CREATE POLICY "inventory_update_own_or_admin" ON public.inventory FOR UPDATE TO authenticated
  USING (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

DROP POLICY IF EXISTS "inventory_delete_admin" ON public.inventory;
CREATE POLICY "inventory_delete_admin" ON public.inventory FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'procurement_officer'));

