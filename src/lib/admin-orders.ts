// The admin orders list, read a chunk at a time so that no single response grows with the number of orders.
import { fetchCancellations, fetchParcels, fetchPartRefunds, withParcels } from "@/lib/parcels";
import type { Order } from "@/components/admin/OrdersManager";
import type { createClient } from "@/lib/supabase/server";

export const ORDERS_CHUNK = 500;

// Only what the orders screen shows. A row from the database also carries big fields (iThink's raw
// shipment response and the like) that the browser has no use for.
const ORDER_FIELDS = [
  "id", "order_number", "customer_name", "customer_email", "customer_phone", "total_amount", "order_status",
  "payment_status", "payment_gateway", "payment_method", "gateway_order_id", "payment_id", "refund_status",
  "shipping_address", "landmark", "city", "state", "pincode", "shipment_status", "shipment_id", "awb_number",
  "shipment_error", "shipping_method", "subtotal_amount", "discount_amount", "coupon_code", "shipping_charge",
  "cod_fee", "is_preorder", "expected_ship_date", "created_at", "confirmed_at", "shipped_at", "delivered_at",
] as const;
const ITEM_FIELDS = ["id", "book_id", "product_name", "product_sku", "quantity", "unit_price", "books"] as const;

function pick(row: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of fields) if (key in row) out[key] = row[key];
  return out;
}

function slimOrder(row: Record<string, unknown>): Order {
  const items = ((row.order_items as Record<string, unknown>[] | null) ?? []).map((item) => pick(item, ITEM_FIELDS));
  return { ...pick(row, ORDER_FIELDS), order_items: items } as unknown as Order;
}

/** `ORDERS_CHUNK` orders from position `from`, newest first, with the number of orders there are in all. */
export async function loadOrdersChunk(supabase: Awaited<ReturnType<typeof createClient>>, from: number) {
  const { data, error, count } = await supabase
    .from("orders")
    .select("*, order_items(*, books(image_url))", { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, from + ORDERS_CHUNK - 1);
  if (error) throw new Error(`Loading orders failed: ${error.message}`);
  const orders = ((data ?? []) as Record<string, unknown>[]).map(slimOrder);
  const ids = orders.map((order) => order.id);
  // Those read 100 ids per query. Handed one slice at a time, the slices are read side by side.
  const slices: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) slices.push(ids.slice(i, i + 100));
  // Refunds and cancellations are shown only; the server reads them again before shipping or refunding.
  const [parcels, refunds, cancellations] = await Promise.all([
    Promise.all(slices.map((slice) => fetchParcels(supabase, slice))).then((found) => found.flat()),
    Promise.all(slices.map((slice) => fetchPartRefunds(supabase, slice))).then((found) => found.flat()),
    Promise.all(slices.map((slice) => fetchCancellations(supabase, slice))).then((found) => found.flat()),
  ]);
  return { orders: withParcels(orders, parcels, refunds, cancellations) as Order[], total: count ?? orders.length };
}
