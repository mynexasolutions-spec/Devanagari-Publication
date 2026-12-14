import { createAdminClient } from "@/lib/supabase/admin";
import { fetchParcels, type Parcel } from "@/lib/parcels";
import { fetchAllRows } from "@/lib/fetch-all";
import { isCancelledStatus } from "@/lib/ithink";
import { progressFromParcels, setOrderProgress, type ProgressOrder } from "@/lib/order-progress";
import { partnerOf } from "@/lib/partners";

// Keeps orders.order_status in step with iThink Logistics' live tracking.
// Orders only move forward (confirmed -> shipped -> delivered); a cancelled shipment never cancels the order.

type ScanRow = Record<string, unknown>;

const BATCH_SIZE = 10;
// Batches asked at once, so a large number of parcels still finishes within the server's time limit.
const PARALLEL = 5;
// Opening the orders page triggers a sync, but never more than once a minute per scope (admin = all orders, customer = their email).
const MIN_INTERVAL_MS = 60 * 1000;
const lastRun = new Map<string, number>();

const IST = "+05:30";
const toIso = (value: unknown) =>
  typeof value === "string" && /[1-9]/.test(value) ? new Date(value.trim().replace(" ", "T") + IST).toISOString() : null;

function statusFrom(current: string): "delivered" | "shipped" | null {
  const s = current.toLowerCase();
  if (/cancel/.test(s)) return null;
  if (/deliver/.test(s) && !/undeliver|not deliver|out for|rto|return/.test(s)) return "delivered";
  if (/pick|transit|reached|out for|dispatch|shipped|rto|return|undeliver|attempt|hub|bagged/.test(s)) return "shipped";
  return null; // manifested / new: still just confirmed
}

async function fetchTracking(awbs: string[]): Promise<Record<string, ScanRow>> {
  const accessToken = process.env.ITHINK_ACCESS_TOKEN?.trim();
  const secretKey = process.env.ITHINK_SECRET_KEY?.trim();
  if (!accessToken || !secretKey) return {};
  const response = await fetch("https://api.ithinklogistics.com/api_v3/order/track.json", {
    method: "POST",
    headers: { "content-type": "application/json", "cache-control": "no-cache" },
    body: JSON.stringify({ data: { awb_number_list: awbs.join(","), access_token: accessToken, secret_key: secretKey } }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return {};
  const json = (await response.json()) as { data?: Record<string, ScanRow> };
  return json.data && typeof json.data === "object" ? json.data : {};
}

// When the courier picked the parcel up and, if it arrived, when.
function timesFrom(entry: ScanRow) {
  const scans = Array.isArray(entry.scan_details) ? (entry.scan_details as ScanRow[]) : [];
  const picked = scans.find((s) => /pick/.test(`${s.status} ${s.status_code}`.toLowerCase()));
  const last = (entry.last_scan_details ?? {}) as ScanRow;
  return {
    shippedAt: toIso(picked?.status_date_time) ?? toIso(last.status_date_time) ?? new Date().toISOString(),
    deliveredAt: toIso(last.status_date_time) ?? new Date().toISOString(),
  };
}

async function trackAll(awbs: string[]): Promise<Record<string, ScanRow>> {
  const tracking: Record<string, ScanRow> = {};
  for (let i = 0; i < awbs.length; i += BATCH_SIZE * PARALLEL) {
    const batches = Array.from({ length: PARALLEL }, (_, n) => awbs.slice(i + n * BATCH_SIZE, i + (n + 1) * BATCH_SIZE)).filter((batch) => batch.length);
    const results = await Promise.allSettled(batches.map(fetchTracking));
    // A batch iThink did not answer is tried again on the next sync.
    for (const result of results) if (result.status === "fulfilled") Object.assign(tracking, result.value);
  }
  return tracking;
}

/**
 * checked: orders looked at; updated: orders moved to shipped/delivered;
 * cancelled: AWBs iThink reports as cancelled (not changed here, see actions/ithink-cancelled.ts);
 * unknown: AWBs iThink gave no answer for.
 */
export type SyncResult = {
  checked: number;
  updated: number;
  skipped?: boolean;
  cancelled?: number;
  unknown?: number;
  /** iThink's current_status of each AWB it answered for. */
  statuses?: Record<string, string>;
};

/** Pulls live status for every order that has an AWB and isn't finished, and updates the ones that moved. */
export async function syncOrderStatusesFromIthink({
  email,
  orderId,
  force = false,
}: { email?: string; orderId?: string; force?: boolean } = {}): Promise<SyncResult> {
  const scope = orderId ? `order:${orderId}` : email ? `email:${email.toLowerCase()}` : "all";
  if (!force && Date.now() - (lastRun.get(scope) ?? 0) < MIN_INTERVAL_MS) return { checked: 0, updated: 0, skipped: true };
  lastRun.set(scope, Date.now());

  const admin = createAdminClient();
  const orders = await fetchAllRows((from, to) => {
    let query = admin
      .from("orders")
      .select("id, awb_number, shipment_status, order_status, created_at, confirmed_at, shipped_at, delivered_at")
      .not("awb_number", "is", null)
      .not("order_status", "in", "(delivered,cancelled,payment_failed)")
      .order("id")
      .range(from, to);
    if (email) query = query.eq("customer_email", email.toLowerCase());
    if (orderId) query = query.eq("id", orderId);
    return query;
  }).catch((readError) => {
    console.error("iThink status sync skipped", readError);
    return null;
  });
  if (!orders?.length) return { checked: 0, updated: 0 };

  // Orders sent in parcels are judged on all of them. If parcels can't be read, nothing is changed: going by the
  // first AWB alone could mark a half-sent order as delivered.
  let parcels: Parcel[];
  try {
    parcels = await fetchParcels(admin, orders.map((o) => o.id as string));
  } catch (parcelError) {
    console.error("iThink status sync skipped", parcelError);
    return { checked: 0, updated: 0 };
  }
  const byOrder = new Map<string, Parcel[]>();
  for (const parcel of parcels) byOrder.set(parcel.order_id, [...(byOrder.get(parcel.order_id) ?? []), parcel]);

  const awbs = orders.flatMap((order) => {
    const own = byOrder.get(order.id as string);
    return own
      ? own.filter((p) => partnerOf(p) === "ithink" && p.delivery_status !== "delivered").map((p) => p.awb_number)
      : [order.awb_number as string];
  });
  const tracking = await trackAll(awbs);
  const cancelled = awbs.filter((awb) => tracking[awb] && isCancelledStatus(String(tracking[awb].current_status ?? ""))).length;
  const unknown = awbs.filter((awb) => !tracking[awb]).length;

  let updated = 0;
  for (const order of orders) {
    const own = byOrder.get(order.id as string);
    if (!own) {
      const entry = tracking[order.awb_number as string];
      const next = entry ? statusFrom(String(entry.current_status ?? "")) : null;
      if (!entry || !next) continue;
      const { shippedAt, deliveredAt } = timesFrom(entry);
      if (await setOrderProgress(order as unknown as ProgressOrder, next, shippedAt, deliveredAt)) updated++;
      continue;
    }
    for (const parcel of own) {
      const entry = tracking[parcel.awb_number];
      const status = entry ? statusFrom(String(entry.current_status ?? "")) : null;
      if (!entry || !status || status === parcel.delivery_status) continue;
      const times = timesFrom(entry);
      const patch = {
        delivery_status: status,
        shipped_at: parcel.shipped_at ?? times.shippedAt,
        delivered_at: status === "delivered" ? times.deliveredAt : parcel.delivered_at,
      };
      const { error: parcelError } = await admin.from("shipments").update(patch).eq("id", parcel.id);
      if (!parcelError) Object.assign(parcel, patch);
    }
    if (await progressFromParcels(order as unknown as ProgressOrder, own)) updated++;
  }
  const statuses = Object.fromEntries(
    Object.entries(tracking).map(([awb, entry]) => [awb, String(entry.current_status ?? "")]),
  );
  return { checked: orders.length, updated, cancelled, unknown, statuses };
}
