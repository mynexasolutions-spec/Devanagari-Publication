import "server-only";
import { bookParcel, type BookingContext } from "@/lib/parcel-booking";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ShipmentOverrides, ShipmentTracking } from "@/lib/ithink";

// Indian Courier Company ("Custom API"). It can only take an order and report tracking: the courier is chosen and
// the AWB created in their own panel, and there is no rate, cancel or label call.

const BASE_URL = "https://api.indiancouriercompany.com/api/custom";

export function iccConfig() {
  const email = process.env.ICC_EMAIL?.trim();
  const password = process.env.ICC_PASSWORD?.trim();
  // Optional: their docs list it as required but leave it out of the example. Without it they use the account's pickup address.
  const pickupAddressId = process.env.ICC_PICKUP_ADDRESS_ID?.trim() || undefined;
  if (!email || !password) return null;
  return { email, password, pickupAddressId };
}

export class IccRateLimitError extends Error {
  constructor() {
    super("Indian Courier Company allows 50 requests in 5 minutes. Wait a few minutes and try again.");
  }
}

type IccReply = { ok: boolean; code: string; message: string; data: Record<string, unknown> };

async function call(path: string, body?: unknown): Promise<IccReply> {
  const config = iccConfig();
  if (!config) throw new Error("Indian Courier Company is not configured on the server.");
  const response = await fetch(BASE_URL + path, {
    method: "POST",
    headers: { email: config.email, password: config.password, "content-type": "application/json", accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 429) throw new IccRateLimitError();
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!json) throw new Error(`Indian Courier Company returned HTTP ${response.status}.`);
  // Their docs show {code, message, data}, but the live API answers {success, message, data} on success and
  // {success: false, error: {code, message}} on failure, so both shapes are read.
  const failure = json.error && typeof json.error === "object" ? (json.error as Record<string, unknown>) : null;
  return {
    ok: response.ok && json.success !== false && !failure,
    code: String(json.code ?? failure?.code ?? ""),
    message: String(json.message ?? failure?.message ?? "").slice(0, 300),
    data: (json.data && typeof json.data === "object" ? json.data : {}) as Record<string, unknown>,
  };
}

export const tenDigitPhone = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "").slice(-10);

// Their labels are printed like iThink's, which drops Devanagari, so only plain characters are sent.
const plainName = (name: string, fallback: string) => name.replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim() || fallback;

export function iccOrderBody(context: BookingContext, box: ShipmentOverrides, pickupAddressId?: string) {
  const { order, items, reference, shippingCharge } = context;
  const phone = tenDigitPhone(order.customer_phone);
  if (phone.length !== 10) throw new Error("This order has no 10-digit mobile number.");
  if (!order.shipping_address?.trim() || !order.city?.trim() || !order.state?.trim() || !/^\d{6}$/.test(order.pincode ?? "")) {
    throw new Error("The delivery address needs the street, city, state and a 6-digit pincode.");
  }
  return {
    orderId: reference,
    paymentMode: "Prepaid",
    deliveryAddress: {
      lines: [order.shipping_address, order.landmark].map((line) => line?.trim()).filter(Boolean),
      city: order.city.trim(),
      state: order.state.trim(),
      pincode: order.pincode,
      customerName: order.customer_name?.trim() || "Customer",
    },
    deliveryPhones: [{ phoneNumber: phone, phoneType: "Primary" }],
    physicalWeight: Number(box.weight),
    dimensions: { length: Number(box.length), breadth: Number(box.width), height: Number(box.height) },
    // Their panel's "Payment" is the sum of the product values and ignores invoice.shippingCharge, so the shipping
    // the customer paid is added to the first product: the panel then shows what was actually paid (books + shipping).
    products: items.map((item, index) => ({
      productName: plainName(item.product_name, `Book ${index + 1}`),
      quantity: item.quantity,
      sku: item.product_sku || `BOOK-${index + 1}`,
      orderValue: Number(item.unit_price) * item.quantity + (index === 0 ? shippingCharge : 0),
      hsn: "4901", // printed books
    })),
    invoice: {
      invoiceDate: new Date(order.created_at).toISOString(),
      invoiceNumber: reference,
      shippingCharge: 0, // already inside the product values above
      hasShippingCharge: false,
      discount: 0,
    },
    channel: "Custom",
    orderDate: new Date(order.created_at).toISOString(),
    ...(pickupAddressId ? { pickupAddressId } : {}),
  };
}

export async function createIccShipment(orderId: string, box: ShipmentOverrides) {
  const config = iccConfig();
  if (!config) return { status: "not_configured" as const };
  const admin = createAdminClient();
  // Checked before anything is sent: without the columns the parcel could not be recorded afterwards.
  const { error: columnError } = await admin.from("shipments").select("provider,provider_ref").limit(1);
  if (columnError) return { status: "failed" as const, error: "One setup step is missing: run shipping-partners-migration.sql in Supabase (SQL Editor)." };
  const { data: order, error } = await admin.from("orders").select("payment_method").eq("id", orderId).maybeSingle();
  if (error) throw error;
  if (order?.payment_method === "cod") {
    // Their create-order call has no field for the cash to collect, so it cannot be set reliably.
    return { status: "failed" as const, error: "Cash on Delivery orders cannot be sent to Indian Courier Company. Use iThink for this one." };
  }
  if (Number(box.weight) > 30) return { status: "failed" as const, error: "Indian Courier Company takes parcels up to 30 kg." };

  return bookParcel(orderId, box.items, "icc", async (context) => {
    const reply = await call("/createOrder", iccOrderBody(context, box, config.pickupAddressId));
    if (reply.ok) return { awb: "", courier: null, response: reply };
    // Our numbers are never reused, so this means an earlier try reached them although no answer came back.
    // The invoice number is the same value, so either duplicate error means the same thing.
    if (reply.code === "DUPLICATE_ORDER_ID" || reply.code === "DUPLICATE_INVOICE_NUMBER") {
      return { awb: "", courier: null, response: reply, note: "They already had this order from an earlier try. Check the books and weight in their panel." };
    }
    throw new Error(`Indian Courier Company refused the order: ${reply.message || reply.code || "unknown error"}`);
  });
}

export type IccTracking = { awb: string; courier: string | null; status: string; tracking: ShipmentTracking };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function toTracking(data: Record<string, unknown>): IccTracking {
  const awb = text(data.awbNumber);
  const courier = text(data.courier) || null;
  const status = text(data.currentStatus) || "Unknown";
  const events = (Array.isArray(data.trackingEvents) ? (data.trackingEvents as Record<string, unknown>[]) : [])
    .map((event) => ({
      status: text(event.status) || text(event.statusCode),
      location: text(event.location),
      dateTime: text(event.date),
      remark: text(event.message) || undefined,
    }))
    .sort((a, b) => b.dateTime.localeCompare(a.dateTime));
  const expected = new Date(text(data.estimatedDeliveryDate));
  return {
    awb,
    courier,
    status,
    tracking: {
      awb,
      courier,
      currentStatus: status,
      expectedDeliveryDate: Number.isNaN(expected.getTime())
        ? null
        : expected.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }),
      lastLocation: events[0]?.location || null,
      lastUpdate: events[0]?.dateTime || null,
      history: events,
    },
  };
}

/** Looked up by our own order number and the delivery phone. Null when they have nothing to show yet. */
export async function trackIcc(reference: string, phone: string | null): Promise<IccTracking | null> {
  const query = new URLSearchParams({ orderId: reference, phone: tenDigitPhone(phone) });
  const reply = await call(`/tracking?${query}`);
  if (reply.code === "NOT_FOUND") return null;
  if (!reply.ok) throw new Error(reply.message || "Indian Courier Company could not track this parcel.");
  return toTracking(reply.data);
}

/** What their status text means for the order. Null: still waiting to be picked up, or cancelled. */
export function iccProgress(status: string): "delivered" | "shipped" | null {
  const s = status.toLowerCase();
  if (/cancel|not booked|not picked|pick ?up (scheduled|pending|generated|awaited)/.test(s)) return null;
  if (/deliver/.test(s) && !/undeliver|not deliver|out for|rto|return|fail/.test(s)) return "delivered";
  if (/transit|picked|out for|reached|arrived|dispatch|shipped|rto|return|undeliver|attempt|hub|ndr/.test(s)) return "shipped";
  return null;
}
