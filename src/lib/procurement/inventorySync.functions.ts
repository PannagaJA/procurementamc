/**
 * Server functions for Inventory <-> Procurement synchronization (SOP §8.1–8.6).
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { matchInventoryItem } from "@/lib/procurement/inventorySync";

export const listInventoryLookup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const [{ data: categories, error: catErr }, { data: items, error: invErr }] = await Promise.all([
      db.from("categories").select("id, name, prefix").order("name"),
      db
        .from("inventory")
        .select("id, item_name, item_code, category_id, quantity_available, cost_per_unit, department_id")
        .order("item_name"),
    ]);
    if (catErr || invErr) {
      return {
        ok: false as const,
        error: catErr?.message || invErr?.message || "Failed to load inventory",
      };
    }
    return {
      ok: true as const,
      categories: categories ?? [],
      items: items ?? [],
    };
  });

export const fulfillPrFromStores = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { pr_id: string; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    const { getCallerRoles } = await import("@/server/procurement/roles");
    const held = (await getCallerRoles(context.supabase as any, context.userId)).map((r) => r.role);
    if (!["stores", "procurement_officer", "procurement_executive", "admin"].some((r) => held.includes(r))) {
      return {
        ok: false as const,
        error: "Only Stores, Procurement, or Admin can fulfill a requisition from Central Stores.",
        code: "forbidden",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;

    const { data: pr, error: prErr } = await db
      .from("purchase_requisitions")
      .select("id, pr_number, status, department_id, pr_line_items(*)")
      .eq("id", data.pr_id)
      .single();
    if (prErr || !pr) {
      return { ok: false as const, error: "Purchase requisition not found.", code: "pr_not_found" };
    }
    if (pr.status !== "approved") {
      return {
        ok: false as const,
        error: `Only approved requisitions can be issued from Stores (currently "${pr.status}").`,
        code: "pr_not_approved",
      };
    }

    // Ensure no RFQ or PO was already created for this PR
    const [{ data: existingRfq }, { data: existingPo }] = await Promise.all([
      db.from("rfqs").select("id, rfq_number").eq("pr_id", pr.id).limit(1).maybeSingle(),
      db.from("purchase_orders").select("id, po_number").eq("pr_id", pr.id).limit(1).maybeSingle(),
    ]);
    if (existingRfq) {
      return {
        ok: false as const,
        error: `Cannot issue from Stores: ${existingRfq.rfq_number} is already created for this PR.`,
        code: "rfq_already_exists",
      };
    }
    if (existingPo) {
      return {
        ok: false as const,
        error: `Cannot issue from Stores: ${existingPo.po_number} is already created for this PR.`,
        code: "po_already_exists",
      };
    }

    const lineItems: any[] = pr.pr_line_items ?? [];
    if (lineItems.length === 0) {
      return { ok: false as const, error: "Requisition has no line items.", code: "no_line_items" };
    }

    const { data: allInventory } = await db
      .from("inventory")
      .select("id, item_name, item_code, category_id, quantity_available, cost_per_unit");
    const stockList: any[] = allInventory ?? [];

    // Verify all lines have sufficient live stock before deducting anything
    const deductions: Array<{ inv: any; line: any; issueQty: number }> = [];
    for (const li of lineItems) {
      const matched = matchInventoryItem(stockList, {
        inventoryItemId: li.inventory_item_id,
        description: li.description,
      });
      const issueQty = Math.max(0, Number(li.qty_required) || 0);
      if (!matched) {
        return {
          ok: false as const,
          error: `Item "${li.description}" is not linked/matched to any Central Stores inventory item.`,
          code: "inventory_item_not_found",
        };
      }
      if (Number(matched.quantity_available || 0) < issueQty) {
        return {
          ok: false as const,
          error: `Insufficient stock for "${matched.item_name}": need ${issueQty}, available ${matched.quantity_available}.`,
          code: "insufficient_stock",
        };
      }
      deductions.push({ inv: matched, line: li, issueQty });
    }

    // Deduct stock & write inventory_history
    for (const d of deductions) {
      const prevQty = Number(d.inv.quantity_available || 0);
      const newQty = Math.max(0, prevQty - d.issueQty);
      const { error: updErr } = await db
        .from("inventory")
        .update({ quantity_available: newQty })
        .eq("id", d.inv.id);
      if (updErr) {
        return { ok: false as const, error: updErr.message, code: "inventory_update_failed" };
      }

      await db.from("inventory_history").insert({
        inventory_id: d.inv.id,
        action: "issued_for_pr",
        changed_by: context.userId,
        details: {
          pr_id: pr.id,
          pr_number: pr.pr_number,
          qty_issued: d.issueQty,
          previous_qty: prevQty,
          new_qty: newQty,
          notes: data.notes?.trim() || `Fulfilled ${pr.pr_number} from Central Stores`,
        },
      });
    }

    const reasonText = `Fulfilled from Central Stores${data.notes?.trim() ? `: ${data.notes.trim()}` : "."}`;
    let finalStatus = "fulfilled_from_stores";
    const { error: prUpdErr } = await db
      .from("purchase_requisitions")
      .update({
        status: finalStatus,
        routing_reason: reasonText,
        updated_at: new Date().toISOString(),
      })
      .eq("id", pr.id);

    if (prUpdErr) {
      // Fallback if the SQL CHECK constraint migration hasn't been applied yet
      finalStatus = "archived";
      await db
        .from("purchase_requisitions")
        .update({
          status: finalStatus,
          routing_reason: reasonText,
          updated_at: new Date().toISOString(),
        })
        .eq("id", pr.id);
    }

    return { ok: true as const, prNumber: pr.pr_number, status: finalStatus };
  });

/**
 * Automatically synchronize accepted GRN quantities into Central Stores inventory.
 * Idempotent: skips if this GRN already has a "grn_received" entry in inventory_history.
 */
export async function syncGrnToInventory(
  admin: any,
  input: { grnId: string; actorId: string },
): Promise<void> {
  try {
    const { data: existingSync } = await admin
      .from("inventory_history")
      .select("id")
      .eq("action", "grn_received")
      .contains("details", { grn_id: input.grnId })
      .limit(1);
    if (existingSync && existingSync.length > 0) return;

    const { data: grn } = await admin
      .from("grns")
      .select(`
        id, grn_number, status, po_id,
        purchase_orders (
          id, po_number, pr_id, department_id,
          purchase_requisitions (id, pr_number, pr_line_items(*))
        ),
        grn_lines (id, description, qty_accepted, unit_price)
      `)
      .eq("id", input.grnId)
      .maybeSingle();

    if (!grn || (grn.status !== "accepted" && grn.status !== "partially_accepted")) return;

    const acceptedLines = (grn.grn_lines ?? []).filter((l: any) => Number(l.qty_accepted) > 0);
    if (acceptedLines.length === 0) return;

    const prLines: any[] = grn.purchase_orders?.purchase_requisitions?.pr_line_items ?? [];
    const { data: allInventory } = await admin
      .from("inventory")
      .select("id, item_name, category_id, quantity_available, cost_per_unit");
    const stockList: any[] = allInventory ?? [];

    let fallbackCategoryId: string | null = null;
    if (prLines.some((pl: any) => !pl.inventory_category_id)) {
      const { data: firstCat } = await admin.from("categories").select("id").limit(1).maybeSingle();
      fallbackCategoryId = firstCat?.id ?? null;
    }

    for (const line of acceptedLines) {
      const qtyAdded = Number(line.qty_accepted) || 0;
      if (qtyAdded <= 0) continue;

      const matchedPrLine = prLines.find(
        (pl: any) =>
          String(pl.description || "").trim().toLowerCase() ===
          String(line.description || "").trim().toLowerCase(),
      );

      const matchedInv = matchInventoryItem(stockList, {
        inventoryItemId: matchedPrLine?.inventory_item_id,
        description: line.description,
      });

      if (matchedInv) {
        const prevQty = Number(matchedInv.quantity_available || 0);
        const newQty = prevQty + qtyAdded;
        await admin
          .from("inventory")
          .update({
            quantity_available: newQty,
            cost_per_unit: Number(line.unit_price) > 0 ? Number(line.unit_price) : matchedInv.cost_per_unit,
          })
          .eq("id", matchedInv.id);

        matchedInv.quantity_available = newQty;

        await admin.from("inventory_history").insert({
          inventory_id: matchedInv.id,
          action: "grn_received",
          changed_by: input.actorId,
          details: {
            grn_id: grn.id,
            grn_number: grn.grn_number,
            po_id: grn.po_id,
            po_number: grn.purchase_orders?.po_number,
            qty_added: qtyAdded,
            previous_qty: prevQty,
            new_qty: newQty,
          },
        });
      } else {
        const categoryId = matchedPrLine?.inventory_category_id || fallbackCategoryId;
        const { data: createdInv } = await admin
          .from("inventory")
          .insert({
            item_name: String(line.description || "Procured Item").trim(),
            category_id: categoryId,
            department_id: grn.purchase_orders?.department_id ?? null,
            quantity_available: qtyAdded,
            cost_per_unit: Number(line.unit_price) || 0,
            remarks: `Auto-added from ${grn.grn_number} (${grn.purchase_orders?.po_number || "PO"})`,
            created_by: input.actorId,
          })
          .select("id, item_name, quantity_available")
          .single();

        if (createdInv) {
          stockList.push(createdInv);
          await admin.from("inventory_history").insert({
            inventory_id: createdInv.id,
            action: "grn_received",
            changed_by: input.actorId,
            details: {
              grn_id: grn.id,
              grn_number: grn.grn_number,
              po_id: grn.po_id,
              po_number: grn.purchase_orders?.po_number,
              qty_added: qtyAdded,
              previous_qty: 0,
              new_qty: qtyAdded,
            },
          });
        }
      }
    }
  } catch (err) {
    console.warn("[InventorySync] GRN -> Inventory sync warning:", err);
  }
}
