import assert from "node:assert/strict";
import {
  computeNetToProcure,
  evaluatePrStockFulfillment,
  matchInventoryItem,
} from "./inventorySync";

// 1. Net-to-procure calculations
assert.deepEqual(computeNetToProcure(10, 15), {
  netToProcure: 0,
  availableStock: 15,
  stockStatus: "in_stock",
});
assert.deepEqual(computeNetToProcure(10, 4), {
  netToProcure: 6,
  availableStock: 4,
  stockStatus: "partial",
});
assert.deepEqual(computeNetToProcure(10, 0), {
  netToProcure: 10,
  availableStock: 0,
  stockStatus: "out_of_stock",
});

// 2. Match inventory item by ID first, then case-insensitive name
const stock = [
  { id: "inv-1", item_name: "A4 Paper Ream", quantity_available: 20, cost_per_unit: 250 },
  { id: "inv-2", item_name: "Whiteboard Marker", quantity_available: 3, cost_per_unit: 30 },
];
assert.equal(matchInventoryItem(stock, { inventoryItemId: "inv-2" })?.id, "inv-2");
assert.equal(matchInventoryItem(stock, { description: "  a4 paper ream " })?.id, "inv-1");
assert.equal(matchInventoryItem(stock, { description: "Oscilloscope" }), null);

// 3. Evaluate PR stock fulfillment
const full = evaluatePrStockFulfillment(
  [{ description: "A4 Paper Ream", qty_required: 10, inventory_item_id: "inv-1" }],
  stock,
);
assert.equal(full.canFulfillAll, true);
assert.equal(full.lines[0].shortfall, 0);

const partial = evaluatePrStockFulfillment(
  [{ description: "Whiteboard Marker", qty_required: 10, inventory_item_id: "inv-2" }],
  stock,
);
assert.equal(partial.canFulfillAll, false);
assert.equal(partial.anyInStock, true);
assert.equal(partial.lines[0].shortfall, 7);

console.log("inventorySync tests passed");
