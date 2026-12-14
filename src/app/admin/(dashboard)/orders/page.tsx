import { headers } from "next/headers";
import { after } from "next/server";
import { reconcilePayments } from "@/lib/payu-reconcile";
import { syncRefundStatuses } from "@/lib/refund-sync";
import { syncOrderStatusesFromIthink } from "@/lib/ithink-sync";
import { syncPartRefunds } from "@/lib/part-refund-sync";
import { syncIccParcels } from "@/lib/icc-sync";
import { OrdersLoader } from "@/components/admin/OrdersLoader";
import { createClient } from "@/lib/supabase/server";
import { parseShippingDefaults } from "@/lib/shipping-defaults";

// Server actions fired from this page (creating shipments) run under this limit too.
export const maxDuration = 60;

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  // Refresh statuses from iThink after the page is sent (throttled), so a slow courier API never holds up the admin.
  // Changes show on the next load.
  after(() => syncOrderStatusesFromIthink().catch((error) => console.error("iThink status sync failed", error)));
  after(() => syncIccParcels().catch((error) => console.error("Indian Courier sync failed", error)));
  // Also re-checks unpaid orders with PayU, for payments that never got reported back.
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "") || `https://${(await headers()).get("host")}`;
  after(() => reconcilePayments(siteUrl));
  after(() => syncRefundStatuses());
  after(() => syncPartRefunds());

  // Missing row or column (migration not run yet) simply means the built-in values.
  const { data: settings } = await (await createClient()).from("admin_settings").select("shipping_defaults").eq("id", 1).maybeSingle();

  // The orders themselves are fetched by the browser in small pieces, so this response stays tiny.
  // The stamp tells the loader that an action re-rendered the page and the list should be read again.
  // eslint-disable-next-line react-hooks/purity
  const stamp = Date.now();

  return (
    <div className="w-full">
      <OrdersLoader stamp={stamp} initialQuery={q} shippingDefaults={parseShippingDefaults(settings?.shipping_defaults)} />
    </div>
  );
}
