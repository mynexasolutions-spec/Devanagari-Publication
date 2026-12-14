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

export type ShippableOrder = {
  awb_number: string | null;
  order_items?: ShippableItem[];
  shipments?: Parcel[];
  part_refunds?: PartRefund[];
};

export const liveRefunds = (order: ShippableOrder) => (order.part_refunds ?? []).filter((r) => r.status !== "failed");

export const PARCEL_STATUS_LABELS: Record<Parcel["delivery_status"], string> = {
  booked: "Ready to dispatch",
  shipped: "Shipped",
  delivered: "Delivered",
};

export const refundedCopies = (order: ShippableOrder, itemId: string) =>
  liveRefunds(order)
    .flatMap((refund) => refund.items)
    .filter((line) => line.order_item_id === itemId)
    .reduce((sum, line) => sum + line.quantity, 0);

/** Copies of each order item that are neither in a parcel nor refunded. */
export function remainingQuantities(order: ShippableOrder): Record<string, number> {
  const parcels = order.shipments ?? [];
  // Orders shipped before parcels existed carry only an AWB, which covered everything.
  const shippedWhole = parcels.length === 0 && Boolean(order.awb_number);
  const left: Record<string, number> = {};
  for (const item of order.order_items ?? []) left[item.id] = shippedWhole ? 0 : item.quantity;
  for (const parcel of [...parcels, ...liveRefunds(order)]) {
    for (const line of parcel.items) {
      if (line.order_item_id in left) left[line.order_item_id] = Math.max(0, left[line.order_item_id] - line.quantity);
    }
  }
  return left;
}

export const hasUnshipped = (order: ShippableOrder) => Object.values(remainingQuantities(order)).some((n) => n > 0);

export const orderAwbs = (order: ShippableOrder): string[] =>
  order.shipments?.length ? order.shipments.map((p) => p.awb_number).filter(Boolean) : order.awb_number ? [order.awb_number] : [];

export const selectionValue = (items: ShippableItem[], selection: Record<string, number>) =>
  items.reduce((sum, item) => sum + Number(item.unit_price) * (selection[item.id] ?? 0), 0);

/**
 * Cash to collect with this parcel: its share of the order total by book value, so shipping, COD fee and
 * discount are spread across parcels. The parcel that empties the order takes whatever is left, so the
 * parcels always add up to exactly the order total.
 */
export function parcelCodAmount(order: ShippableOrder, total: number, selection: Record<string, number>): number {
  const items = order.order_items ?? [];
  const left = remainingQuantities(order);
  const due = Math.max(0, total - (order.shipments ?? []).reduce((sum, p) => sum + Number(p.cod_amount), 0));
  if (items.every((item) => (selection[item.id] ?? 0) >= left[item.id])) return Math.round(due * 100) / 100;
  const all = items.reduce((sum, item) => sum + Number(item.unit_price) * item.quantity, 0);
  return all > 0 ? Math.min(due, Math.round((total * selectionValue(items, selection)) / all)) : 0;
}

/** The chosen books, checked against what is still unshipped. No choice means everything that is left. */
export function resolveSelection(order: ShippableOrder, chosen?: unknown): Record<string, number> {
  const left = remainingQuantities(order);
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

const REFUND_COLUMNS = "id,order_id,items,amount,status,token,request_id,created_at";

/** Book-wise refunds of the given orders, or of every order. */
export async function fetchPartRefunds(client: unknown, orderIds?: string[]): Promise<PartRefund[]> {
  const db = client as { from(table: string): { select(columns: string): Query } };
  const chunks: (string[] | undefined)[] = orderIds ? [] : [undefined];
  for (let i = 0; i < (orderIds?.length ?? 0); i += ID_CHUNK) chunks.push(orderIds!.slice(i, i + ID_CHUNK));

  const refunds: PartRefund[] = [];
  for (const ids of chunks) {
    for (let from = 0; ; from += PAGE) {
      let query = db.from("order_refunds").select(REFUND_COLUMNS);
      if (ids) query = query.in("order_id", ids);
      const { data, error } = await query.order("order_id").order("created_at").range(from, from + PAGE - 1);
      // Without the table no book can have been refunded. Any other error must stop the caller.
      if (error && (error.code === "PGRST205" || error.code === "42P01")) return [];
      if (error) throw new Error(`Could not read refunds: ${error.message}`);
      const rows = (data ?? []) as PartRefund[];
      refunds.push(...rows);
      if (rows.length < PAGE) break;
    }
  }
  return refunds;
}

function groupByOrder<T extends { order_id: string }>(rows: T[]) {
  const byOrder = new Map<string, T[]>();
  for (const row of rows) byOrder.set(row.order_id, [...(byOrder.get(row.order_id) ?? []), row]);
  return byOrder;
}

/** Puts each order's parcels and book-wise refunds on it. Both are needed to know what is left to ship. */
export function withParcels<T extends { id: string }>(
  orders: T[],
  parcels: Parcel[],
  refunds: PartRefund[],
): (T & { shipments: Parcel[]; part_refunds: PartRefund[] })[] {
  const sent = groupByOrder(parcels);
  const refunded = groupByOrder(refunds);
  return orders.map((order) => ({ ...order, shipments: sent.get(order.id) ?? [], part_refunds: refunded.get(order.id) ?? [] }));
}
