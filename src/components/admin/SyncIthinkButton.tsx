"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, RefreshCw, X } from "lucide-react";
import { syncWithIthinkAction, type SyncIthinkResult } from "@/actions/shipments";
import { btnSecondary } from "./ui";

/** Pulls the live status of every open shipment from both shipping partners and says what changed. */
export function SyncIthinkButton() {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SyncIthinkResult | null>(null);

  const run = async () => {
    setRunning(true);
    setResult(null);
    try {
      setResult(await syncWithIthinkAction());
    } catch {
      setResult({ error: "Connection problem. Please try again." });
    }
    setRunning(false);
    router.refresh();
  };

  return (
    <>
      <button type="button" onClick={run} disabled={running} className={btnSecondary + " disabled:opacity-60"}>
        {running ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
        {running ? "Syncing..." : "Sync tracking"}
      </button>

      {result && (
        // Fixed to the window: the page header clips anything that hangs out of it.
        <div
          role="status"
          className="fixed right-4 top-20 z-[90] w-[calc(100vw-2rem)] max-w-sm rounded-lg border border-gray-200 bg-white p-4 text-left text-sm shadow-xl"
        >
          <button
            type="button"
            onClick={() => setResult(null)}
            aria-label="Close"
            className="absolute right-2 top-2 rounded p-1 text-gray-400 hover:bg-gray-100"
          >
            <X className="h-4 w-4" />
          </button>
          {"error" in result ? (
            <p className="flex items-start gap-2 pr-6 text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {result.error}
            </p>
          ) : (
            <div className="space-y-2 pr-6">
              <p className="flex items-start gap-2 font-medium text-gray-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                {result.checked} open shipments checked. {result.updated} {result.updated === 1 ? "order" : "orders"} moved to Shipped or Delivered.
              </p>
              {result.cancelled > 0 && (
                <p className="flex items-start gap-2 text-amber-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  {result.cancelled} {result.cancelled === 1 ? "shipment was" : "shipments were"} cancelled in iThink. Press &quot;iThink cancelled&quot; to ship
                  {result.cancelled === 1 ? " it" : " them"} again.
                </p>
              )}
              {result.unknown > 0 && (
                <p className="text-xs text-gray-500">No update yet for {result.unknown}; sync again in a while.</p>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
