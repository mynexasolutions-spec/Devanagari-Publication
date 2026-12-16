// Server only: keeps orders and their book-wise refunds in step with PayU.
import { fetchCancellations, fetchParcels, fetchPartRefunds, hasUnshipped, withParcels, type ShippableItem } from "@/lib/parcels";
import { matchRefunds, refundsEverything } from "@/lib/part-refunds";
import { getPayuRefunds } from "@/lib/payu";
import { createAdminClient } from "@/lib/supabase/admin";

const COLUMNS =
  "id,total_amount,discount_amount,payment_method,payment_status,payment_id,order_status,shipment_status,awb_number,cancelled_at,order_items(id,product_name,quantity,unit_price)";

type RefundableOrder = {
  id: string;
  total_amount: number;
  discount_amount: number | null;
  payment_method: string | null;
  payment_status: string;
  payment_id: string | null;
  order_status: string;
  shipment_status: string | null;
  awb_number: string | null;
  cancelled_at: string | null;
  order_items: ShippableItem[];
};

/** The order with its parcels and book-wise refunds, or null. */
export async function loadRefundableOrder(orderId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.from("orders").select(COLUMNS).eq("id", orderId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const [order] = withParcels(
    [data as unknown as RefundableOrder],
    await fetchParcels(admin, [orderId]),
    await fetchPartRefunds(admin, [orderId]),
    await fetchCancellations(admin, [orderId]),
  );
  return order;
}

/** After a refund changes: fixes the shipment status, and the order's status when no book is left on it. */
export async function settleOrderAfterRefunds(orderId: string): Promise<void> {
  const admin = createAdminClient();
  const order = await loadRefundableOrder(orderId);
  if (!order?.part_refunds.length) return;

  // Refunded books need no parcel; a failed refund puts them back on the list.
  if (order.shipments.length && ["partial", "created"].includes(order.shipment_status ?? "")) {
    const next = hasUnshipped(order) ? "partial" : "created";
    if (next !== order.shipment_status) {
      const { error } = await admin.from("orders").update({ shipment_status: next }).eq("id", orderId).eq("shipment_status", order.shipment_status);
      if (error) throw error;
    }
  }

  const allBack = refundsEverything(order) && !order.part_refunds.some((r) => r.status === "processing");
  if (allBack && order.payment_status === "paid") {
    const { error } = await admin
      .from("orders")
      .update({ payment_status: "refunded", order_status: "cancelled", cancelled_at: order.cancelled_at ?? new Date().toISOString() })
      .eq("id", orderId)
      .eq("payment_status", "paid");
    if (error) throw error;
    await admin.from("orders").update({ refund_status: "pending" }).eq("id", orderId);
  } else if (!allBack && order.payment_status === "refunded" && order.part_refunds.some((r) => r.status === "failed")) {
    // One of the refunds that emptied the order failed, so money is still owed: allow another attempt.
    const { error } = await admin.from("orders").update({ payment_status: "paid" }).eq("id", orderId).eq("payment_status", "refunded");
    if (error) throw error;
    await admin.from("orders").update({ refund_status: null }).eq("id", orderId);
  }
}

/** Reads PayU and updates this order's unfinished refunds. */
export async function reconcilePartRefunds(orderId: string): Promise<void> {
  const order = await loadRefundableOrder(orderId);
  if (!order?.payment_id || !order.part_refunds.length) return;
  const { updates } = matchRefunds(order.part_refunds, await getPayuRefunds(order.payment_id), Date.now());
  const admin = createAdminClient();
  for (const { id, status, request_id } of updates) {
    const before = order.part_refunds.find((r) => r.id === id)!.status;
    const { error } = await admin.from("order_refunds").update({ status, request_id }).eq("id", id).eq("status", before);
    if (error) throw error;
  }
  await settleOrderAfterRefunds(orderId);
}

const MIN_INTERVAL_MS = 60 * 1000;
const MAX_PER_RUN = 40;
let lastRun = 0;

/** Checks unfinished book-wise refunds with PayU. Throttled, and never throws. */
export async function syncPartRefunds(): Promise<void> {
  if (Date.now() - lastRun < MIN_INTERVAL_MS) return;
  lastRun = Date.now();
  try {
    const { data, error } = await createAdminClient()
      .from("order_refunds")
      .select("order_id")
      .in("status", ["processing", "pending"])
      .order("created_at", { ascending: false })
      .limit(MAX_PER_RUN);
    if (error) return console.error("Book-wise refund sync skipped (has part-refunds-migration.sql been run?)", error.message);
    for (const orderId of new Set((data ?? []).map((row) => row.order_id as string))) {
      await reconcilePartRefunds(orderId).catch((orderError) => console.error("Refund check failed for an order", orderId, orderError));
    }
  } catch (error) {
    console.error("Book-wise refund sync failed", error);
  }
}
