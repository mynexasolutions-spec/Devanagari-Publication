// What the ERP needs to show authors their website sales: copies per book per day.
// Deliberately carries no customer name, phone, email, address or order number.
// Pure (no database), so it can be checked on its own.
import { indiaDay, isSale, type ErpOrder, type ErpRefund } from "./erp-summary";

/** An author earns on money actually received: paid online, or Cash on Delivery once delivered or paid. */
export function countsForAuthor(order: Pick<ErpOrder, "order_status" | "payment_status" | "payment_method">) {
  if (!isSale(order)) return false;
  return order.payment_method !== "cod" || order.order_status === "delivered" || order.payment_status === "paid";
}

/** A book's photo addresses, cover first. */
export function bookPhotos(cover: unknown, others: unknown): string[] {
  const all = [cover, ...(Array.isArray(others) ? others : [])];
  return [...new Set(all.filter((u): u is string => typeof u === "string" && u.startsWith("https://")))];
}

export function onlineSales(orders: (ErpOrder & { refunds: ErpRefund[] })[]) {
  const lines = new Map<string, { date: string; bookId: string; quantity: number; amount: number }>();
  let unknown = 0; // copies of items that are no longer linked to any book

  for (const order of orders) {
    if (!countsForAuthor(order)) continue;
    const date = indiaDay(order.created_at);
    const refunded = order.refunds.filter((r) => r.status !== "failed").flatMap((r) => r.items ?? []);
    for (const item of order.order_items ?? []) {
      const quantity = item.quantity - refunded.filter((l) => l.order_item_id === item.id).reduce((s, l) => s + l.quantity, 0);
      if (quantity <= 0) continue;
      if (!item.book_id) {
        unknown += quantity;
        continue;
      }
      const key = `${date}|${item.book_id}`;
      let line = lines.get(key);
      if (!line) lines.set(key, (line = { date, bookId: item.book_id, quantity: 0, amount: 0 }));
      line.quantity += quantity;
      line.amount += quantity * Number(item.unit_price);
    }
  }

  return {
    unknown,
    sales: [...lines.values()]
      .map((l) => ({ ...l, amount: Math.round(l.amount * 100) / 100 }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.bookId.localeCompare(b.bookId)),
  };
}
