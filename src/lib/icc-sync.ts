import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { iccConfig, iccProgress, IccRateLimitError, trackIcc } from "@/lib/icc";
import { fetchParcels } from "@/lib/parcels";
import { PROGRESS_COLUMNS, progressFromParcels, type ProgressOrder } from "@/lib/order-progress";

// Picks up the AWB once a parcel is booked in the Indian Courier panel, and follows it until delivery.
// Their limit is 50 requests in 5 minutes and one request covers one parcel, so each run asks about only a few,
// starting with the ones asked about longest ago.

const MIN_INTERVAL_MS = 5 * 60 * 1000;
const lastRun = new Map<string, number>();

export type IccSyncResult = { checked: number; updated: number; limited?: boolean; unknown: number };

type OpenParcel = { id: string; order_id: string; provider_ref: string; awb_number: string; courier: string | null; delivery_status: string; shipped_at: string | null };
type OpenOrder = ProgressOrder & { awb_number: string | null; customer_phone: string | null };

export async function syncIccParcels({
  orderId,
  email,
  force = false,
  limit = 10,
}: { orderId?: string; email?: string; force?: boolean; limit?: number } = {}): Promise<IccSyncResult> {
  const none = { checked: 0, updated: 0, unknown: 0 };
  if (!iccConfig()) return none;
  const scope = orderId ? `order:${orderId}` : email ? `email:${email.toLowerCase()}` : "all";
  if (!force && Date.now() - (lastRun.get(scope) ?? 0) < MIN_INTERVAL_MS) return none;
  lastRun.set(scope, Date.now());

  const admin = createAdminClient();
  let query = admin
    .from("shipments")
    .select("id,order_id,provider_ref,awb_number,courier,delivery_status,shipped_at,orders!inner(customer_email,order_status)")
    .eq("provider", "icc")
    .neq("delivery_status", "delivered")
    .not("orders.order_status", "in", "(delivered,cancelled,payment_failed)")
    .order("checked_at", { ascending: true, nullsFirst: true })
    .limit(limit);
  if (orderId) query = query.eq("order_id", orderId);
  if (email) query = query.eq("orders.customer_email", email.toLowerCase());
  const { data, error } = await query;
  // Before the migration is run there are no such parcels.
  if (error) {
    console.error("Indian Courier sync skipped", error.message);
    return none;
  }
  const parcels = (data ?? []) as unknown as OpenParcel[];
  if (!parcels.length) return none;

  const { data: orderRows, error: orderError } = await admin
    .from("orders")
    .select(`${PROGRESS_COLUMNS}, customer_phone`)
    .in("id", [...new Set(parcels.map((p) => p.order_id))]);
  if (orderError) throw orderError;
  const orders = new Map((orderRows as OpenOrder[]).map((order) => [order.id, order]));

  const result: IccSyncResult = { checked: 0, updated: 0, unknown: 0 };
  const touched = new Set<string>();
  for (const parcel of parcels) {
    const order = orders.get(parcel.order_id);
    if (!order) continue;
    try {
      const found = await trackIcc(parcel.provider_ref, order.customer_phone);
      result.checked++;
      const patch: Record<string, unknown> = { checked_at: new Date().toISOString() };
      if (!found) result.unknown++;
      else {
        if (found.awb) patch.awb_number = found.awb;
        if (found.courier) patch.courier = found.courier;
        const next = iccProgress(found.status);
        if (next && next !== parcel.delivery_status) {
          const when = found.tracking.lastUpdate || new Date().toISOString();
          patch.delivery_status = next;
          patch.shipped_at = parcel.shipped_at ?? when;
          if (next === "delivered") patch.delivered_at = when;
        }
      }
      const { error: saveError } = await admin.from("shipments").update(patch).eq("id", parcel.id);
      if (saveError) continue;
      if (patch.awb_number && patch.awb_number !== parcel.awb_number) {
        result.updated++;
        if (!order.awb_number) await admin.from("orders").update({ awb_number: patch.awb_number }).eq("id", order.id).is("awb_number", null);
      }
      if (patch.delivery_status) touched.add(order.id);
    } catch (trackError) {
      if (trackError instanceof IccRateLimitError) {
        result.limited = true;
        break;
      }
      result.unknown++;
      console.error("Indian Courier tracking failed", parcel.provider_ref, trackError instanceof Error ? trackError.message : trackError);
      // Moved to the back of the queue, so one bad parcel does not hold up the others.
      await admin.from("shipments").update({ checked_at: new Date().toISOString() }).eq("id", parcel.id);
    }
  }

  if (touched.size) {
    const all = await fetchParcels(admin, [...touched]);
    for (const id of touched) {
      if (await progressFromParcels(orders.get(id)!, all.filter((p) => p.order_id === id))) result.updated++;
    }
  }
  return result;
}
