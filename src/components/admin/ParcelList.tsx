import { Truck } from "lucide-react";
import { PARCEL_STATUS_LABELS, remainingQuantities, type ShippableOrder } from "@/lib/parcels";
import { TrackShipmentButton } from "./TrackShipmentButton";
import { PartnerBadge } from "./PartnerBadge";
import { IccPendingActions } from "./IccPendingActions";
import { awaitingBooking, partnerOf } from "@/lib/partners";

/** Every parcel of an order and the books still waiting. `compact` suits the orders table. */
export function ParcelList({ order, compact = false }: { order: ShippableOrder; compact?: boolean }) {
  const left = remainingQuantities(order);
  const waiting = (order.order_items ?? []).filter((item) => left[item.id] > 0);

  return (
    <div className="mb-1.5 space-y-2">
      {(order.shipments ?? []).map((parcel, index) => (
        <div key={parcel.id} className={compact ? "" : "rounded-md border border-gray-200 p-2"}>
          <div className="flex flex-wrap items-center gap-1.5">
            <PartnerBadge partner={partnerOf(parcel)} />
            {parcel.awb_number && (
              <span className="flex items-center gap-1 font-mono text-xs font-semibold text-indigo-700">
                <Truck className="h-3 w-3" />
                {parcel.awb_number}
              </span>
            )}
          </div>
          <p className="text-xs text-gray-700">
            Parcel {index + 1} · {awaitingBooking(parcel) ? "To book" : PARCEL_STATUS_LABELS[parcel.delivery_status]}
            {parcel.courier && partnerOf(parcel) === "icc" ? ` · ${parcel.courier}` : ""}
            {Number(parcel.cod_amount) > 0 ? ` · COD ₹${parcel.cod_amount}` : ""}
          </p>
          {!compact && (
            <ul className="my-1 text-xs text-gray-700">
              {parcel.items.map((line) => (
                <li key={line.order_item_id}>
                  {line.name} × {line.quantity}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1 space-y-1.5">
            {parcel.awb_number && <TrackShipmentButton awb={parcel.awb_number} />}
            {partnerOf(parcel) === "icc" && parcel.delivery_status === "booked" && <IccPendingActions parcel={parcel} />}
          </div>
        </div>
      ))}
      {waiting.length > 0 && (
        <p className="text-xs font-medium text-amber-700">
          Not sent yet:{" "}
          {compact
            ? `${waiting.reduce((sum, item) => sum + left[item.id], 0)} book(s)`
            : waiting.map((item) => `${item.product_name} × ${left[item.id]}`).join(", ")}
        </p>
      )}
    </div>
  );
}
