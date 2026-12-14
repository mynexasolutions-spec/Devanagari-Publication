"use client";

// Fetches the orders in small requests, each retried, so a weak connection shows a message instead of
// taking the whole page down. The list on screen stays while a newer one is being fetched.

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { OrdersManager, type Order } from "./OrdersManager";
import { ShippingDefaultsContext } from "./ShippingDefaultsContext";
import type { ShippingDefaults } from "@/lib/shipping-defaults";

const AT_ONCE = 3;
const ATTEMPTS = 3;

type Chunk = { orders: Order[]; total: number };

async function fetchChunk(from: number): Promise<Chunk> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`/api/admin/orders?from=${from}`, { cache: "no-store" });
      if (response.status === 401) throw new Error("signed-out");
      if (!response.ok) throw new Error(`Server answered ${response.status}`);
      return (await response.json()) as Chunk;
    } catch (error) {
      if (attempt >= ATTEMPTS || (error as Error).message === "signed-out") throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}

async function fetchEverything(
  onProgress: (loaded: number, total: number) => void,
  onNewest: (newest: Order[]) => void,
): Promise<Order[]> {
  const first = await fetchChunk(0);
  // Keyed by id: an order placed between two requests shifts the rows and would repeat one.
  const byId = new Map(first.orders.map((order) => [order.id, order]));
  onProgress(byId.size, first.total);
  if (first.orders.length < first.total) onNewest(first.orders);
  const size = first.orders.length;
  const starts: number[] = [];
  for (let from = size; size > 0 && from < first.total; from += size) starts.push(from);
  for (let i = 0; i < starts.length; i += AT_ONCE) {
    const chunks = await Promise.all(starts.slice(i, i + AT_ONCE).map(fetchChunk));
    for (const chunk of chunks) for (const order of chunk.orders) byId.set(order.id, order);
    onProgress(byId.size, first.total);
  }
  return [...byId.values()];
}

/** `stamp` changes whenever the server re-renders the page (after an action), which means: load again. */
export function OrdersLoader({
  stamp,
  initialQuery,
  shippingDefaults,
}: {
  stamp: number;
  initialQuery: string;
  shippingDefaults: ShippingDefaults;
}) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [failed, setFailed] = useState<"" | "network" | "signed-out">("");
  // True while the screen holds only the newest orders and the older ones are still on their way.
  const [partial, setPartial] = useState(false);
  const shown = useRef(false);
  const running = useRef(false);
  const again = useRef(false);

  const load = useCallback(async () => {
    // One load at a time; a request made meanwhile runs right after.
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    do {
      again.current = false;
      try {
        const next = await fetchEverything(
          (loaded, total) => setProgress({ loaded, total }),
          (newest) => {
            // Only when the screen is still empty: a full list is never swapped for a shorter one.
            if (shown.current || again.current) return;
            shown.current = true;
            setOrders(newest);
            setPartial(true);
          },
        );
        // A list fetched before the latest change would undo it on screen.
        if (!again.current) {
          shown.current = true;
          setOrders(next);
          setPartial(false);
        }
        setFailed("");
      } catch (error) {
        console.error("Loading orders failed", error);
        setFailed((error as Error).message === "signed-out" ? "signed-out" : "network");
      }
    } while (again.current);
    running.current = false;
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, stamp]);

  const notice = failed && (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span className="font-medium">
        {failed === "signed-out"
          ? "You have been signed out. Log in again."
          : partial
            ? `Older orders did not load. Only the newest ${orders?.length ?? 0} are shown.`
            : orders
            ? "Could not refresh the orders. You are seeing the earlier list."
            : "Could not load the orders. Check your internet connection."}
      </span>
      <button type="button" onClick={() => void load()} className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-red-100">
        <RefreshCw className="h-3.5 w-3.5" /> Try again
      </button>
    </div>
  );

  if (!orders) {
    return (
      <>
        {notice}
        {!failed && (
          <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-gray-700">
            <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
            <p className="font-medium">
              Loading orders{progress.total ? ` ${progress.loaded} / ${progress.total}` : "..."}
            </p>
          </div>
        )}
      </>
    );
  }

  return (
    <ShippingDefaultsContext.Provider value={shippingDefaults}>
      {notice}
      {partial && !failed && (
        <div role="status" className="mb-4 flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          Loading older orders {progress.loaded} / {progress.total}. Counts, search and export are incomplete until then.
        </div>
      )}
      <OrdersManager orders={orders} initialQuery={initialQuery} />
    </ShippingDefaultsContext.Provider>
  );
}
