import { hasUnshipped, remainingQuantities, type ShippableItem, type ShippableOrder } from "@/lib/parcels";

// The orders as Indian Courier Company's "Bulk Booking" upload wants them (one row per order, up to 5 books).
// No server-only imports: it is built in the browser from the orders already on the page. The column names and
// order are copied from their template, so keep them as they are.

export const BULK_MAX_BOOKS = 5;

export const BULK_HEADERS = [
  "Order Date", "Shipment ID", "Order ID", "Amount", "Payment Type", "First Name", "Last Name", "Address 1", "Address 2",
  "Landmark", "Phone 1", "Phone 2", "Customer Mail ID", "City", "EwayBillNumber", "EBN Expiry Date", "State", "Delivery Pincode",
  "Weight", "Length", "Height", "Breadth", "Invoice No.", "Invoice Date", "Shipping Charges", "Discount",
  ...Array.from({ length: BULK_MAX_BOOKS }, (_, i) => [`SKU ${i + 1}`, `Product ${i + 1}`, `Quantity ${i + 1}`, `Price ${i + 1}`]).flat(),
];

export type BulkBox = { weight: string; length: string; height: string; breadth: string };

export type BulkOrder = Omit<ShippableOrder, "order_items"> & {
  id: string;
  order_items?: (ShippableItem & { product_sku?: string | null })[];
  order_number: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  total_amount: number;
  order_status: string;
  payment_status: string;
  payment_method: string | null;
  shipping_address: string | null;
  landmark: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  shipping_charge: number | null;
  discount_amount: number | null;
  is_preorder?: boolean | null;
  shipping_method: string | null;
  created_at: string;
};

/** Why an order is left out of the file, or null if it can go. */
export function bulkBlocker(order: BulkOrder): string | null {
  if (order.order_status === "cancelled" || order.order_status === "payment_failed") return "Cancelled or failed";
  if (order.payment_status?.startsWith("refund")) return "Refunded";
  if (order.payment_method !== "cod" && order.payment_status !== "paid") return "Not paid";
  // Same as Ship Selected: an express order is shipped from its own button. A pre-order goes, and is released.
  if (order.shipping_method === "express") return "Express (ship one by one)";
  if (!hasUnshipped(order)) return "Already shipped";
  return null;
}

// Their labels are printed like iThink's, which drops Devanagari, so names and books go as plain characters.
const plain = (text: string | null | undefined, fallback = "") => (text ?? "").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim() || fallback;
const oneLine = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
const tenDigits = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "").slice(-10);
const money = (value: number) => String(Math.round(value * 100) / 100);

/** 5/4/2026, the way their template writes dates, in Indian time. */
function bulkDate(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "numeric", year: "numeric" }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("day")}/${part("month")}/${part("year")}`;
}

export const shipmentId = (prefix: string, n: number) => `${prefix}${String(n).padStart(6, "0")}`;

export type BulkResult = {
  rows: string[][];
  /** Reason -> number of orders left out. */
  skipped: Map<string, number>;
  /** Orders with more than 5 books: only the first 5 are listed. */
  truncated: number;
  cod: number;
  /** The shipment number to start from next time. */
  next: number;
};

/**
 * `references` holds the order number each order carries at Indian Courier (they differ from the website's for a
 * parcel after the first, or after a re-send). Without an entry the website's order number is used.
 */
export function buildBulkRows(
  orders: BulkOrder[],
  options: { prefix: string; start: number; box: BulkBox; references?: Map<string, string> },
): BulkResult {
  const rows: string[][] = [];
  const skipped = new Map<string, number>();
  let truncated = 0;
  let cod = 0;
  let n = options.start;

  for (const order of orders) {
    const reason = bulkBlocker(order);
    if (reason) {
      skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
      continue;
    }
    const left = remainingQuantities(order);
    const lines = (order.order_items ?? []).map((item) => ({ item, quantity: left[item.id] ?? 0 })).filter((line) => line.quantity > 0);
    if (lines.length > BULK_MAX_BOOKS) truncated++;
    // Shipping and discount were charged once on the order: they go with the first parcel only.
    const first = !order.shipments?.length;
    const isCod = order.payment_method === "cod";
    if (isCod) cod++;
    const booksValue = lines.reduce((sum, line) => sum + Number(line.item.unit_price) * line.quantity, 0);
    const shipping = first ? Number(order.shipping_charge ?? 0) : 0;
    const discount = first ? Number(order.discount_amount ?? 0) : 0;
    const amount = first ? Number(order.total_amount) : booksValue;

    const words = plain(order.customer_name, "Customer").split(" ");
    const lastName = words.length > 1 ? words.pop()! : "";
    const date = bulkDate(order.created_at);
    const reference = options.references?.get(order.id) ?? order.order_number;

    const books = Array.from({ length: BULK_MAX_BOOKS }, (_, i) => {
      const line = lines[i];
      if (!line) return ["", "", "", ""];
      return [line.item.product_sku || `BOOK-${i + 1}`, plain(line.item.product_name, `Book ${i + 1}`), String(line.quantity), money(Number(line.item.unit_price))];
    }).flat();

    rows.push([
      date,
      shipmentId(options.prefix, n++),
      reference,
      money(amount),
      isCod ? "COD" : "prepaid",
      words.join(" "),
      lastName,
      oneLine(order.shipping_address),
      "",
      oneLine(order.landmark),
      tenDigits(order.customer_phone),
      "",
      order.customer_email ?? "",
      oneLine(order.city),
      "",
      "",
      oneLine(order.state),
      order.pincode ?? "",
      options.box.weight,
      options.box.length,
      options.box.height,
      options.box.breadth,
      reference,
      date,
      money(shipping),
      money(discount),
      ...books,
    ]);
  }
  return { rows, skipped, truncated, cod, next: n };
}
