import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCancellations, fetchParcels, fetchPartRefunds, parcelCodAmount, remainingQuantities, resolveSelection, selectionValue, withParcels } from "@/lib/parcels";
import { PARTNERS, type ShippingPartner } from "@/lib/partners";

// Everything about sending a parcel that does not depend on who carries it: locking the order so it cannot be
// sent twice, working out which books go, and recording the result.

export type BookingOrder = {
  id: string; order_number: string; customer_name: string | null; customer_email: string | null;
  customer_phone: string | null; total_amount: number; payment_method: string | null;
  shipping_address: string | null; landmark: string | null; city: string | null;
  state: string | null; pincode: string | null; shipment_status: string | null; is_preorder: boolean | null;
  shipping_charge: number | null; order_status: string; awb_number: string | null;
  shipment_response: unknown; created_at: string;
};
export type BookingItem = { id: string; product_name: string; product_sku: string | null; quantity: number; unit_price: number };

export type BookingContext = {
  order: BookingOrder;
  /** The books in this parcel, with the number of copies going now. */
  items: BookingItem[];
  /** The order id to give the partner: unique for every parcel. */
  reference: string;
  codAmount: number;
  shippingCharge: number;
  /** Books plus shipping, without the COD handling fee. */
  merchandiseTotal: number;
};

export type Booked = {
  /** Empty when the partner assigns the AWB later. */
  awb: string;
  courier: string | null;
  response: unknown;
  note?: string;
};

export async function bookParcel(orderId: string, chosen: unknown, partner: ShippingPartner, send: (context: BookingContext) => Promise<Booked>) {
  const { label } = PARTNERS[partner];
  const admin = createAdminClient();
  const columns = "id,order_number,customer_name,customer_email,customer_phone,total_amount,payment_method,shipping_address,landmark,city,state,pincode,shipment_status,shipping_charge,is_preorder,order_status,awb_number,shipment_response,created_at";
  const { data: current, error: orderError } = await admin.from("orders")
    .select(columns).eq("id", orderId).maybeSingle<BookingOrder>();
  if (orderError) throw orderError;
  if (!current) throw new Error("Order not found");
  if (current.shipment_status === "created") return { status: "already_created" as const };
  if (current.order_status === "cancelled") return { status: "cancelled" as const };
  // Pre-orders stay unshipped until an admin presses "Release for shipping" (which clears is_preorder).
  if (current.is_preorder) return { status: "preorder_hold" as const };
  // Manual retries (e.g. an admin re-submitting with corrected dimensions) can restart from "failed", not just "pending".
  // The shipment uses the row returned by this claim: customers can't edit the address once it is "processing",
  // so this is the final address.
  const { data: order, error: claimError } = await admin.from("orders")
    .update({ shipment_status: "processing", shipment_error: null }).eq("id", orderId).in("shipment_status", ["pending", "failed", "partial"])
    .neq("order_status", "cancelled")
    .select(columns).maybeSingle<BookingOrder>();
  if (claimError) throw claimError;
  if (!order) return { status: "already_processing" as const };
  // A failed attempt must not forget parcels that already went out.
  const fallbackStatus = current.shipment_status === "partial" ? "partial" : "failed";
  let booked: Booked | null = null;
  let reference = "";
  try {
    const { data: items, error: itemsError } = await admin.from("order_items")
      .select("id,product_name,product_sku,quantity,unit_price").eq("order_id", orderId);
    if (itemsError) throw itemsError;
    const allItems = (items || []) as BookingItem[];
    if (!allItems.length) throw new Error("Order has no items to ship");

    const [withSent] = withParcels([{ id: orderId, awb_number: order.awb_number, order_items: allItems }], await fetchParcels(admin, [orderId]), await fetchPartRefunds(admin, [orderId]), await fetchCancellations(admin, [orderId]));
    const selection = resolveSelection(withSent, chosen);
    const left = remainingQuantities(withSent);
    const complete = allItems.every((item) => (selection[item.id] ?? 0) === left[item.id]);
    const seq = Math.max(0, ...withSent.shipments.map((parcel) => parcel.seq)) + 1;
    const orderItems = allItems.filter((item) => selection[item.id]).map((item) => ({ ...item, quantity: selection[item.id] }));
    // Shipping was charged once per order, so it is declared on the first parcel only.
    const shippingCharge = seq === 1 ? Number(order.shipping_charge ?? 0) : 0;
    const codAmount = order.payment_method === "cod" ? parcelCodAmount(withSent, Number(order.total_amount), selection) : 0;
    // Every parcel needs its own order number; a whole order keeps its own.
    // After a shipment was cancelled or removed (see actions/ithink-cancelled.ts) the old number may still be
    // taken at the partner, so the new booking gets a short unique ending.
    const rebooking = Boolean((order.shipment_response as { cancelled_in_ithink?: unknown } | null)?.cancelled_in_ithink);
    reference = (seq === 1 && complete ? order.order_number : `${order.order_number}-${seq}`)
      + (rebooking ? `-R${Date.now().toString(36).slice(-4).toUpperCase()}` : "");
    // Partners validate the declared value as merchandise only (books + shipping). The COD handling fee is
    // collected through the COD amount instead.
    const merchandiseTotal = selectionValue(allItems, selection) + shippingCharge;

    booked = await send({ order, items: orderItems, reference, codAmount, shippingCharge, merchandiseTotal });

    const { error: parcelError } = await admin.from("shipments").insert({
      id: crypto.randomUUID(), order_id: orderId, seq, awb_number: booked.awb, courier: booked.courier, cod_amount: codAmount, response: booked.response,
      items: orderItems.map((item) => ({ order_item_id: item.id, name: item.product_name, quantity: item.quantity })),
      // Left to the column's default for iThink, which therefore keeps working before the migration is run.
      ...(partner === "ithink" ? {} : { provider: partner, provider_ref: reference }),
    });
    if (parcelError) throw new Error(parcelError.message);
    // orders.awb_number keeps the first parcel's AWB, which the rest of the site uses to mean "dispatch has begun".
    const { error: updateError } = await admin.from("orders").update({ shipment_status: complete ? "created" : "partial", shipment_id: order.order_number, awb_number: order.awb_number ?? (booked.awb || null), shipment_response: booked.response, shipment_error: null }).eq("id", orderId);
    if (updateError) throw new Error(updateError.message);
    return { status: "created" as const, waybill: booked.awb || null, complete, note: booked.note };
  } catch (error) {
    const reason = error instanceof Error ? error.message : `${label} shipment creation failed`;
    // The partner may already have taken the parcel: say so, or a retry would book it twice.
    const message = !booked
      ? reason
      : booked.awb
        ? `Courier booked AWB ${booked.awb} but it could not be saved. Cancel it in ${label} before retrying. (${reason})`
        : `${label} received order ${reference} but it could not be saved. Delete it there before retrying. (${reason})`;
    await admin.from("orders").update({ shipment_status: fallbackStatus, shipment_error: message }).eq("id", orderId);
    console.error(`${label} shipment creation failed`, { orderId, message });
    return { status: "failed" as const, error: message };
  }
}

export type BookResult = Awaited<ReturnType<typeof bookParcel>>;
