-- Link Procurement PRs & GRNs with Central Stores Inventory (SOP §8.1–8.6)
-- Apply in Supabase SQL Editor.

ALTER TABLE public.purchase_requisitions
  DROP CONSTRAINT IF EXISTS purchase_requisitions_status_check;

ALTER TABLE public.purchase_requisitions
  ADD CONSTRAINT purchase_requisitions_status_check
  CHECK (status IN (
    'draft',
    'submitted',
    'under_review',
    'approved',
    'rejected',
    'escalated_to_evp',
    'archived',
    'fulfilled_from_stores'
  ));

ALTER TABLE public.pr_line_items
  ADD COLUMN IF NOT EXISTS inventory_item_id uuid REFERENCES public.inventory(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS inventory_category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL;
