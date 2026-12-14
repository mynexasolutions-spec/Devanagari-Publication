import { PARTNER_IDS, PARTNERS, awaitingBooking, partnerOf, type ShippingPartner } from "@/lib/partners";
import type { Order } from "./OrdersManager";
import { card } from "./ui";

export type PartnerFilter = "all" | ShippingPartner;

/** The partners carrying this order's parcels. Orders shipped before parcels existed are iThink's. */
export const orderPartners = (order: Order): ShippingPartner[] =>
  order.shipments?.length ? [...new Set(order.shipments.map(partnerOf))] : order.awb_number ? ["ithink"] : [];

const emptyCounts = () => ({ parcels: 0, toBook: 0, pickup: 0, transit: 0, delivered: 0 });

function countByPartner(orders: Order[]) {
  const counts = { ithink: emptyCounts(), icc: emptyCounts() };
  const add = (partner: ShippingPartner, bucket: "toBook" | "pickup" | "transit" | "delivered") => {
    counts[partner].parcels++;
    counts[partner][bucket]++;
  };
  for (const order of orders) {
    if (order.order_status === "cancelled" || order.order_status === "payment_failed") continue;
    if (order.shipments?.length) {
      for (const parcel of order.shipments) {
        add(
          partnerOf(parcel),
          awaitingBooking(parcel) ? "toBook" : parcel.delivery_status === "booked" ? "pickup" : parcel.delivery_status === "shipped" ? "transit" : "delivered",
        );
      }
    } else if (order.awb_number) {
      add("ithink", order.order_status === "delivered" ? "delivered" : order.order_status === "shipped" ? "transit" : "pickup");
    }
  }
  return counts;
}

/** Parcel counts for each shipping partner. Clicking one shows only its orders. */
export function PartnerStats({ orders, active, onPick }: { orders: Order[]; active: PartnerFilter; onPick: (next: PartnerFilter) => void }) {
  const counts = countByPartner(orders);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {PARTNER_IDS.map((id) => {
        const c = counts[id];
        const cells: [string, number][] = [
          ...(id === "icc" ? ([["To book", c.toBook]] as [string, number][]) : []),
          ["Awaiting pickup", c.pickup],
          ["In transit", c.transit],
          ["Delivered", c.delivered],
        ];
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active === id}
            onClick={() => onPick(active === id ? "all" : id)}
            className={`${card} cursor-pointer p-3 text-left transition ${active === id ? "ring-2 ring-brand-500" : "hover:border-gray-300"}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`rounded px-2 py-0.5 text-xs font-semibold ring-1 ${PARTNERS[id].badge}`}>{PARTNERS[id].label}</span>
              <span className="text-xs font-medium text-gray-700">
                <span className="text-base font-bold tabular-nums text-gray-900">{c.parcels}</span> parcels
              </span>
            </div>
            <div className={`mt-2.5 grid gap-2 ${cells.length === 4 ? "grid-cols-4" : "grid-cols-3"}`}>
              {cells.map(([label, value]) => (
                <div key={label}>
                  <p className="text-[11px] leading-tight text-gray-600">{label}</p>
                  <p className="text-sm font-bold tabular-nums text-gray-900">{value}</p>
                </div>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-gray-500">{active === id ? "Showing only these orders. Click to show all." : "Click to see these orders"}</p>
          </button>
        );
      })}
    </div>
  );
}
