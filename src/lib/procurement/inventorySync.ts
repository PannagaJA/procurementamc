/**
 * Pure Inventory <-> Procurement synchronization helpers (SOP §8.1–8.6).
 * Shared by PR creation, Stores fulfillment, RFQ/PO stock checks, and GRN acceptance.
 */

export type InventoryStockRecord = {
  id: string;
  item_name: string;
  item_code?: string | null;
  category_id?: string | null;
  quantity_available: number;
  cost_per_unit?: number | null;
};

export type LineStockSummary = {
  netToProcure: number;
  availableStock: number;
  stockStatus: "in_stock" | "partial" | "out_of_stock";
};

export function computeNetToProcure(qtyRequiredRaw: number, availableStockRaw: number): LineStockSummary {
  const qtyRequired = Math.max(0, Number(qtyRequiredRaw) || 0);
  const availableStock = Math.max(0, Number(availableStockRaw) || 0);
  const netToProcure = Math.max(0, qtyRequired - availableStock);

  if (qtyRequired > 0 && netToProcure === 0) {
    return { netToProcure: 0, availableStock, stockStatus: "in_stock" };
  }
  if (availableStock > 0 && netToProcure < qtyRequired) {
    return { netToProcure, availableStock, stockStatus: "partial" };
  }
  return { netToProcure, availableStock, stockStatus: "out_of_stock" };
}

export function matchInventoryItem<T extends InventoryStockRecord>(
  items: T[],
  criteria: { inventoryItemId?: string | null; description?: string | null },
): T | null {
  if (!items || items.length === 0) return null;
  if (criteria.inventoryItemId) {
    const byId = items.find((it) => it.id === criteria.inventoryItemId);
    if (byId) return byId;
  }
  const needle = String(criteria.description || "")
    .trim()
    .toLowerCase();
  if (!needle) return null;
  return items.find((it) => String(it.item_name || "").trim().toLowerCase() === needle) ?? null;
}

export function evaluatePrStockFulfillment(
  lineItems: Array<{
    description: string;
    qty_required: number;
    inventory_item_id?: string | null;
  }>,
  inventory: InventoryStockRecord[],
): {
  canFulfillAll: boolean;
  anyInStock: boolean;
  lines: Array<{
    description: string;
    qtyRequired: number;
    availableStock: number;
    shortfall: number;
    matchedItem: InventoryStockRecord | null;
  }>;
} {
  if (!lineItems || lineItems.length === 0) {
    return { canFulfillAll: false, anyInStock: false, lines: [] };
  }

  const lines = lineItems.map((li) => {
    const matched = matchInventoryItem(inventory, {
      inventoryItemId: li.inventory_item_id,
      description: li.description,
    });
    const qtyRequired = Math.max(0, Number(li.qty_required) || 0);
    const availableStock = matched ? Math.max(0, Number(matched.quantity_available) || 0) : 0;
    const shortfall = Math.max(0, qtyRequired - availableStock);
    return {
      description: li.description,
      qtyRequired,
      availableStock,
      shortfall,
      matchedItem: matched,
    };
  });

  return {
    canFulfillAll: lines.every((l) => l.matchedItem !== null && l.shortfall === 0 && l.qtyRequired > 0),
    anyInStock: lines.some((l) => l.availableStock > 0),
    lines,
  };
}
