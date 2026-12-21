// Partial shipments: one order can go out as several parcels (shipments-migration.sql).
// No server-only imports here: the admin dialog uses the same maths the server does.

export type ParcelItem = { order_item_id: string; name: string; quantity: number };

export type Parcel = {
  id: string;
  order_id: string;
  seq: number;
  items: ParcelItem[];
  awb_number: string;
  courier: string | null;
  cod_amount: number;
  /** Missing on a database that has not had shipping-partners-migration.sql. */
  provider?: string | null;
  provider_ref?: string | null;
  delivery_status: "booked" | "shipped" | "delivered";
  created_at: string;
  shipped_at: string | null;
  delivered_at: string | null;
};

export type ShippableItem = { id: string; product_name: string; quantity: number; unit_price: number; book_id?: string | null };

/** A book-wise refund (part-refunds-migration.sql). Unless it failed, its copies are not to be shipped. */
export type PartRefund = {
  id: string;
  order_id: string;
  items: ParcelItem[];
  amount: number;
  status: "processing" | "pending" | "completed" | "failed";
  token: string;
  request_id: string | null;
  created_at: string;
};

/** Books taken off an order without a refund (book-cancel-migration.sql). They are not to be shipped. */
export type Cancellation = {
  id: string;
  order_id: string;
  items: ParcelItem[];
  /** Value of these books. A COD order no longer collects it; money paid online is not returned. */
  amount: number;
  created_at: string;
};

export type ShippableOrder = {
  awb_number: string | null;
  order_items?: ShippableItem[];
  shipments?: Parcel[];
  part_refunds?: PartRefund[];
  cancellations?: Cancellation[];
};

export const liveRefunds = (order: ShippableOrder) => (order.part_refunds ?? []).filter((r) => r.status !== "failed");

export const PARCEL_STATUS_LABELS: Record<Parcel["delivery_status"], string> = {
  booked: "Ready to dispatch",
  shipped: "Shipped",
  delivered: "Delivered",
};

const copiesIn = (rows: { items: ParcelItem[] }[], itemId: string) =>
  rows
    .flatMap((row) => row.items)
    .filter((line) => line.order_item_id === itemId)
    .reduce((sum, line) => sum + line.quantity, 0);

export const cancelledCopies = (order: ShippableOrder, itemId: string) => copiesIn(order.cancellations ?? [], itemId);

/** Copies no longer part of the order: refunded or cancelled. */
export const droppedCopies = (order: ShippableOrder, itemId: string) =>
  copiesIn(liveRefunds(order), itemId) + cancelledCopies(order, itemId);

export const cancelledTotal = (order: { cancellations?: Cancellation[] }) =>
  Math.round((order.cancellations ?? []).reduce((sum, c) => sum + Number(c.amount), 0) * 100) / 100;

/** Cash no longer to be collected because books were cancelled. Money already paid online stays received. */
export const codReduction = (order: { payment_method?: string | null; cancellations?: Cancellation[] }) =>
  order.payment_method === "cod" ? cancelledTotal(order) : 0;

/** Copies of each order item that are not in a parcel, refunded or cancelled. */
export function remainingQuantities(order: ShippableOrder): Record<string, number> {
  const parcels = order.shipments ?? [];
  // Orders shipped before parcels existed carry only an AWB, which covered everything.
  const shippedWhole = parcels.length === 0 && Boolean(order.awb_number);
  const left: Record<string, number> = {};
  for (const item of order.order_items ?? []) left[item.id] = shippedWhole ? 0 : item.quantity;
  for (const parcel of [...parcels, ...liveRefunds(order), ...(order.cancellations ?? [])]) {
    for (const line of parcel.items) {
      if (line.order_item_id in left) left[line.order_item_id] = Math.max(0, left[line.order_item_id] - line.quantity);
    }
  }
  return left;
}

export const hasUnshipped = (order: ShippableOrder) => Object.values(remainingQuantities(order)).some((n) => n > 0);

export type BookState = "delivered" | "shipped" | "booked" | "unsent" | "refunding" | "refunded" | "cancelled";

/**
 * Where the copies of one book are, for showing on the order. Empty while nothing has happened to the order yet.
 * A refunded copy shows as refunded even if it had been sent; copies not yet sent are taken as refunded first.
 */
export function bookStates(order: ShippableOrder & { order_status: string }, item: ShippableItem): { state: BookState; count: number }[] {
  const parcels = order.shipments ?? [];
  const refunds = liveRefunds(order);
  const cancelled = cancelledCopies(order, item.id);
  if (!parcels.length && !order.awb_number && !refunds.length && !cancelled) return [];

  const sent = { delivered: 0, shipped: 0, booked: 0 };
  for (const parcel of parcels) sent[parcel.delivery_status] += copiesIn([parcel], item.id);
  // Orders shipped before parcels existed carry only an AWB, which covered everything.
  if (!parcels.length && order.awb_number) {
    sent[order.order_status === "delivered" ? "delivered" : order.order_status === "shipped" ? "shipped" : "booked"] = item.quantity;
  }

  const completed = copiesIn(refunds.filter((r) => r.status === "completed"), item.id);
  const refunded = copiesIn(refunds, item.id);
  const unsent = Math.max(0, item.quantity - cancelled - sent.delivered - sent.shipped - sent.booked);
  let refundedAfterSending = Math.max(0, refunded - unsent);
  for (const state of ["delivered", "shipped", "booked"] as const) {
    const taken = Math.min(sent[state], refundedAfterSending);
    sent[state] -= taken;
    refundedAfterSending -= taken;
  }

  const states: { state: BookState; count: number }[] = [
    { state: "delivered", count: sent.delivered },
    { state: "shipped", count: sent.shipped },
    { state: "booked", count: sent.booked },
    { state: "unsent", count: order.order_status === "cancelled" ? 0 : Math.max(0, unsent - refunded) },
    { state: "refunded", count: completed },
    { state: "refunding", count: refunded - completed },
    { state: "cancelled", count: cancelled },
  ];
  return states.filter((s) => s.count > 0);
}

export const orderAwbs = (order: ShippableOrder): string[] =>
  order.shipments?.length ? order.shipments.map((p) => p.awb_number).filter(Boolean) : order.awb_number ? [order.awb_number] : [];

export const selectionValue = (items: ShippableItem[], selection: Record<string, number>) =>
  items.reduce((sum, item) => sum + Number(item.unit_price) * (selection[item.id] ?? 0), 0);

/**
 * Cash to collect with this parcel: its share of what the order still owes (total less cancelled books) by book
 * value, so shipping, COD fee and discount are spread across parcels. The parcel that empties the order takes
 * whatever is left, so the parcels always add up to exactly that amount.
 */
export function parcelCodAmount(order: ShippableOrder, total: number, selection: Record<string, number>): number {
  const items = order.order_items ?? [];
  const left = remainingQuantities(order);
  const net = Math.max(0, total - cancelledTotal(order));
  const due = Math.max(0, net - (order.shipments ?? []).reduce((sum, p) => sum + Number(p.cod_amount), 0));
  if (items.every((item) => (selection[item.id] ?? 0) >= left[item.id])) return Math.round(due * 100) / 100;
  const all = items.reduce((sum, item) => sum + Number(item.unit_price) * (item.quantity - cancelledCopies(order, item.id)), 0);
  return all > 0 ? Math.min(due, Math.round((net * selectionValue(items, selection)) / all)) : 0;
}

/** The chosen books, checked against `left` (by default what is still unshipped). No choice means all of it. */
export function resolveSelection(order: ShippableOrder, chosen?: unknown, left = remainingQuantities(order)): Record<string, number> {
  const selection: Record<string, number> = {};
  if (chosen === undefined) {
    for (const [id, n] of Object.entries(left)) if (n > 0) selection[id] = n;
  } else {
    if (!chosen || typeof chosen !== "object") throw new Error("Choose the books for this parcel.");
    for (const [id, n] of Object.entries(chosen as Record<string, unknown>)) {
      if (n === 0) continue;
      if (!Object.hasOwn(left, id) || typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > left[id]) {
        throw new Error("The chosen books no longer match this order. Refresh the page and try again.");
      }
      selection[id] = n;
    }
  }
  if (!Object.keys(selection).length) throw new Error("Choose at least one book that has not been shipped yet.");
  return selection;
}

const COLUMNS = "id,order_id,seq,items,awb_number,courier,cod_amount,delivery_status,created_at,shipped_at,delivered_at";
const PARTNER_COLUMNS = `${COLUMNS},provider,provider_ref`;
const PAGE = 1000;
const ID_CHUNK = 100;

type Query = PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> & {
  in(column: string, values: string[]): Query;
  order(column: string): Query;
  range(from: number, to: number): Query;
};

/** Parcels of the given orders, or of every order. Access is whatever the passed client is allowed. */
export async function fetchParcels(client: unknown, orderIds?: string[]): Promise<Parcel[]> {
  const db = client as { from(table: string): { select(columns: string): Query } };
  const chunks: (string[] | undefined)[] = orderIds ? [] : [undefined];
  for (let i = 0; i < (orderIds?.length ?? 0); i += ID_CHUNK) chunks.push(orderIds!.slice(i, i + ID_CHUNK));

  const parcels: Parcel[] = [];
  let columns = PARTNER_COLUMNS;
  for (const ids of chunks) {
    for (let from = 0; ; from += PAGE) {
      let query = db.from("shipments").select(columns);
      if (ids) query = query.in("order_id", ids);
      const { data, error } = await query.order("order_id").order("seq").range(from, from + PAGE - 1);
      // Before shipping-partners-migration.sql the partner columns do not exist; every parcel is then iThink's.
      if (error?.code === "42703" && columns !== COLUMNS) {
        columns = COLUMNS;
        from -= PAGE;
        continue;
      }
      if (error) throw new Error(`Could not read parcels (is shipments-migration.sql applied?): ${error.message}`);
      const rows = (data ?? []) as Parcel[];
      parcels.push(...rows);
      if (rows.length < PAGE) break;
    }
  }
  return parcels;
}

/** Every row of a per-order table, or none when its migration has not been run yet. */
async function fetchOrderRows<T>(client: unknown, table: string, columns: string, what: string, orderIds?: string[]): Promise<T[]> {
  const db = client as { from(table: string): { select(columns: string): Query } };
  const chunks: (string[] | undefined)[] = orderIds ? [] : [undefined];
  for (let i = 0; i < (orderIds?.length ?? 0); i += ID_CHUNK) chunks.push(orderIds!.slice(i, i + ID_CHUNK));

  const found: T[] = [];
  for (const ids of chunks) {
    for (let from = 0; ; from += PAGE) {
      let query = db.from(table).select(columns);
      if (ids) query = query.in("order_id", ids);
      const { data, error } = await query.order("order_id").order("created_at").range(from, from + PAGE - 1);
      // Without the table there can be no such row. Any other error must stop the caller.
      if (error && (error.code === "PGRST205" || error.code === "42P01")) return [];
      if (error) throw new Error(`Could not read ${what}: ${error.message}`);
      const rows = (data ?? []) as T[];
      found.push(...rows);
      if (rows.length < PAGE) break;
    }
  }
  return found;
}

/** Book-wise refunds of the given orders, or of every order. */
export const fetchPartRefunds = (client: unknown, orderIds?: string[]) =>
  fetchOrderRows<PartRefund>(client, "order_refunds", "id,order_id,items,amount,status,token,request_id,created_at", "refunds", orderIds);

/** Books cancelled without a refund, for the given orders or every order. */
export const fetchCancellations = (client: unknown, orderIds?: string[]) =>
  fetchOrderRows<Cancellation>(client, "order_cancellations", "id,order_id,items,amount,created_at", "cancelled books", orderIds);

function groupByOrder<T extends { order_id: string }>(rows: T[]) {
  const byOrder = new Map<string, T[]>();
  for (const row of rows) byOrder.set(row.order_id, [...(byOrder.get(row.order_id) ?? []), row]);
  return byOrder;
}

/** Puts each order's parcels, book-wise refunds and cancelled books on it. All are needed to know what is left to ship. */
export function withParcels<T extends { id: string }>(
  orders: T[],
  parcels: Parcel[],
  refunds: PartRefund[],
  cancellations: Cancellation[],
): (T & { shipments: Parcel[]; part_refunds: PartRefund[]; cancellations: Cancellation[] })[] {
  const sent = groupByOrder(parcels);
  const refunded = groupByOrder(refunds);
  const cancelled = groupByOrder(cancellations);
  return orders.map((order) => ({
    ...order,
    shipments: sent.get(order.id) ?? [],
    part_refunds: refunded.get(order.id) ?? [],
    cancellations: cancelled.get(order.id) ?? [],
  }));
}
