import { createAdminClient } from "@/lib/supabase/admin";
import type { Parcel } from "@/lib/parcels";

// Moves an order to shipped or delivered from the state of its parcels, whoever carries each one.
// Orders only move forward (confirmed -> shipped -> delivered).

export type ProgressOrder = {
  id: string;
  shipment_status: string | null;
  order_status: string | null;
  created_at: string;
  confirmed_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
};

export const PROGRESS_COLUMNS = "id, awb_number, shipment_status, order_status, created_at, confirmed_at, shipped_at, delivered_at";

/** Saves the new status, if there is one. Returns true when the order changed. */
export async function setOrderProgress(
  order: ProgressOrder,
  next: "shipped" | "delivered",
  shippedAt: string | null,
  deliveredAt: string | null,
) {
  if (next === order.order_status) return false;
  const patch: Record<string, unknown> = { order_status: next };
  if (!order.confirmed_at) patch.confirmed_at = order.created_at;
  if (!order.shipped_at) patch.shipped_at = shippedAt;
  if (next === "delivered" && !order.delivered_at) patch.delivered_at = deliveredAt;
  const { error } = await createAdminClient().from("orders").update(patch).eq("id", order.id);
  return !error;
}

/** An order is delivered only when every book has been sent and every parcel has arrived. */
export async function progressFromParcels(order: ProgressOrder, parcels: Parcel[]) {
  const moved = parcels.filter((p) => p.delivery_status !== "booked");
  if (!moved.length) return false;
  const next = order.shipment_status === "created" && parcels.every((p) => p.delivery_status === "delivered") ? "delivered" : "shipped";
  const shippedAt = moved.map((p) => p.shipped_at).filter(Boolean).sort()[0] ?? new Date().toISOString();
  const deliveredAt = moved.map((p) => p.delivered_at).filter(Boolean).sort().at(-1) ?? new Date().toISOString();
  return setOrderProgress(order, next, shippedAt, deliveredAt);
}
