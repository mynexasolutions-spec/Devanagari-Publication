import TrackShipmentInline from "@/components/TrackShipmentInline";
import { PARCEL_STATUS_LABELS, type Parcel } from "@/lib/parcels";
import { awaitingBooking, PARTNERS, partnerOf } from "@/lib/partners";

/** The customer's view of an order sent in one or more parcels. */
export default function CustomerParcels({
  parcels,
  waiting,
  isCod,
}: {
  parcels: Parcel[];
  waiting: { name: string; quantity: number }[];
  isCod: boolean;
}) {
  return (
    <div className="space-y-2">
      {parcels.map((parcel, index) => (
        <div key={parcel.id} className="space-y-1 rounded-lg border border-gray-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-gray-900">
              Parcel {index + 1}
              {parcels.length > 1 ? ` of ${parcels.length}` : ""}
            </span>
            <span className="font-semibold text-[#C61821]">{awaitingBooking(parcel) ? "Being prepared" : PARCEL_STATUS_LABELS[parcel.delivery_status]}</span>
          </div>
          <ul className="text-gray-700">
            {parcel.items.map((line) => (
              <li key={line.order_item_id}>
                {line.name} × {line.quantity}
              </li>
            ))}
          </ul>
          {parcel.awb_number ? (
            <>
              <p className="text-gray-600">
                Shipped with{" "}
                <span className="font-semibold text-gray-900">
                  {parcel.courier && partnerOf(parcel) === "icc" ? `${parcel.courier} (${PARTNERS.icc.label})` : PARTNERS[partnerOf(parcel)].label}
                </span>
              </p>
              <p className="text-gray-600">
                AWB: <span className="font-mono font-bold text-gray-900">{parcel.awb_number}</span>
              </p>
            </>
          ) : (
            <p className="text-gray-600">Your tracking number will appear here once the courier is booked.</p>
          )}
          {isCod && Number(parcel.cod_amount) > 0 && parcel.delivery_status !== "delivered" && (
            <p className="font-semibold text-amber-700">Pay ₹{parcel.cod_amount} in cash for this parcel.</p>
          )}
          {parcel.awb_number && <TrackShipmentInline awb={parcel.awb_number} />}
        </div>
      ))}
      {waiting.length > 0 && (
        <p className="rounded-lg bg-amber-50 p-3 font-medium text-amber-800">
          Coming in a later parcel: {waiting.map((line) => `${line.name} × ${line.quantity}`).join(", ")}
        </p>
      )}
    </div>
  );
}
