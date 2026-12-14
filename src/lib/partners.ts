// The shipping partners the site books parcels with. No server-only imports: the admin and account screens use this.

export type ShippingPartner = "ithink" | "icc";

export const PARTNERS: Record<ShippingPartner, { label: string; short: string; badge: string }> = {
  ithink: { label: "iThink Logistics", short: "iThink", badge: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  icc: { label: "Indian Courier Company", short: "Indian Courier", badge: "bg-orange-50 text-orange-800 ring-orange-200" },
};

export const PARTNER_IDS = Object.keys(PARTNERS) as ShippingPartner[];

export const isPartner = (value: unknown): value is ShippingPartner => value === "ithink" || value === "icc";

/** Parcels booked before there was a choice carry no partner: they are iThink's. */
export const partnerOf = (parcel: { provider?: string | null }): ShippingPartner => (parcel.provider === "icc" ? "icc" : "ithink");

/** Sent to Indian Courier Company but not yet booked in their panel, so there is no AWB. */
export const awaitingBooking = (parcel: { provider?: string | null; awb_number: string | null }) =>
  partnerOf(parcel) === "icc" && !parcel.awb_number;
