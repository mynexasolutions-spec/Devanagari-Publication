import { bookStates, type BookState, type ShippableItem, type ShippableOrder } from "@/lib/parcels";

const STATE: Record<BookState, { label: string; cls: string }> = {
  delivered: { label: "Delivered", cls: "bg-emerald-50 text-emerald-700" },
  shipped: { label: "Shipped", cls: "bg-indigo-50 text-indigo-700" },
  booked: { label: "Ready to dispatch", cls: "bg-blue-50 text-blue-700" },
  unsent: { label: "Not sent", cls: "bg-amber-50 text-amber-800" },
  refunding: { label: "Refund started", cls: "bg-violet-50 text-violet-700" },
  refunded: { label: "Refunded", cls: "bg-violet-100 text-violet-800" },
  cancelled: { label: "Cancelled", cls: "bg-rose-50 text-rose-700" },
};

/** What has happened to one book of an order: delivered, refunded, not sent and so on. */
export function BookStatus({ order, item }: { order: ShippableOrder & { order_status: string }; item: ShippableItem }) {
  const states = bookStates(order, item);
  if (!states.length) return null;

  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {states.map(({ state, count }) => (
        <span key={state} className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${STATE[state].cls}`}>
          {item.quantity > 1 ? `${count} ` : ""}
          {STATE[state].label}
        </span>
      ))}
    </span>
  );
}
