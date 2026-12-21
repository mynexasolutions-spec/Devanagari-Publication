// Book-wise refunds (part-refunds-migration.sql). Pure maths, shared by the admin dialog and the server.
import { droppedCopies, liveRefunds, remainingQuantities, type PartRefund, type ShippableOrder } from "@/lib/parcels";

const paise = (value: number) => Math.round(value * 100) / 100;

/**
 * Copies of each order item whose money can still be returned: those not shipped yet, plus those already on their
 * way or delivered. A copy in a parcel that has not left is excluded, or it would be refunded and still be sent.
 */
export function refundableQuantities(order: ShippableOrder & { order_status: string }): Record<string, number> {
  const unshipped = remainingQuantities(order);
  const parcels = order.shipments ?? [];
  const delivered = order.order_status === "delivered";
  const gone = parcels.filter((p) => delivered || p.delivery_status !== "booked").flatMap((p) => p.items);
  // Orders shipped before parcels existed carry only an AWB, which covered everything.
  const goneWhole = !parcels.length && Boolean(order.awb_number) && (delivered || order.order_status === "shipped");

  const refundable: Record<string, number> = {};
  for (const item of order.order_items ?? []) {
    const sent = goneWhole ? item.quantity : gone.filter((line) => line.order_item_id === item.id).reduce((sum, line) => sum + line.quantity, 0);
    refundable[item.id] = Math.max(0, Math.min(item.quantity - droppedCopies(order, item.id), unshipped[item.id] + sent));
  }
  return refundable;
}

export const refundedTotal = (order: ShippableOrder) => paise(liveRefunds(order).reduce((sum, r) => sum + Number(r.amount), 0));

/** True when, after this selection, every copy is refunded and nothing was ever shipped. */
export function refundsEverything(order: ShippableOrder, selection: Record<string, number> = {}): boolean {
  if (order.awb_number || order.shipments?.length) return false;
  const items = order.order_items ?? [];
  const done: Record<string, number> = {};
  for (const refund of liveRefunds(order)) {
    for (const line of refund.items) done[line.order_item_id] = (done[line.order_item_id] ?? 0) + line.quantity;
  }
  return items.length > 0 && items.every((item) => (done[item.id] ?? 0) + (selection[item.id] ?? 0) >= item.quantity);
}

/**
 * Money to return for the chosen copies: their price less their share of the coupon discount. Shipping is only
 * returned when nothing of the order is left, in which case it is whatever has not been refunded yet.
 */
export function partRefundAmount(
  order: ShippableOrder,
  total: number,
  discount: number,
  selection: Record<string, number>,
): number {
  const balance = paise(Math.max(0, total - refundedTotal(order)));
  if (refundsEverything(order, selection)) return balance;
  return Math.min(balance, booksWorth(order, discount, selection));
}

/** What the customer was charged for the chosen copies: their price less their share of the coupon discount. */
export function booksWorth(order: ShippableOrder, discount: number, selection: Record<string, number>): number {
  const items = order.order_items ?? [];
  const gross = items.reduce((sum, item) => sum + Number(item.unit_price) * item.quantity, 0);
  if (gross <= 0) return 0;
  const chosen = items.reduce((sum, item) => sum + Number(item.unit_price) * (selection[item.id] ?? 0), 0);
  return paise((chosen * Math.max(0, gross - discount)) / gross);
}

export type PayuRecord = { id: string; token: string; status: string; amount: number; failed: boolean };

export type RefundUpdate = { id: string; status: PartRefund["status"]; request_id: string | null };

// How long PayU gets to record a request before "nothing found" is believed.
export const SETTLE_MS = 10 * 60 * 1000;

/**
 * Matches our refund rows with PayU's records. `updates` are the rows whose state PayU has moved on;
 * `unknown` are live PayU refunds that no row explains (for example one made in the PayU dashboard).
 */
export function matchRefunds(rows: PartRefund[], records: PayuRecord[], now: number) {
  const free = new Set(records);
  const found = new Map<string, PayuRecord>();
  const take = (row: PartRefund, record: PayuRecord | undefined) => {
    if (!record) return;
    found.set(row.id, record);
    free.delete(record);
  };
  // By reference first, so an amount match can never steal another row's record.
  for (const row of rows) {
    take(row, [...free].find((r) => (row.request_id && r.id === row.request_id) || (r.token && r.token === row.token)));
  }
  for (const row of rows) {
    if (found.has(row.id) || row.status === "failed") continue;
    take(row, [...free].find((r) => !r.failed && Math.abs(r.amount - Number(row.amount)) < 0.01));
  }

  const unknown = [...free].filter((r) => !r.failed);
  const updates: RefundUpdate[] = [];
  for (const row of rows) {
    if (row.status === "failed" || row.status === "completed") continue;
    const record = found.get(row.id);
    let status: PartRefund["status"] = row.status;
    if (record) status = record.failed ? "failed" : /success/i.test(record.status) ? "completed" : "pending";
    // Never sent: only believed when PayU shows no unexplained refund that could be this one.
    else if (row.status === "processing" && !unknown.length && now - new Date(row.created_at).getTime() > SETTLE_MS) {
      status = "failed";
    }
    if (status !== row.status) updates.push({ id: row.id, status, request_id: record?.id ?? row.request_id });
  }
  return { updates, unknown };
}
