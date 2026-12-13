"use client";

import { useState, useTransition } from "react";
import { Clock } from "lucide-react";
import { releasePreorder } from "@/actions/orders";
import { formatShipDate } from "@/lib/site-settings";

/**
 * Shown instead of the "Create shipment" button while an order is a held pre-order.
 * "Release for shipping" is the admin's confirmation that this order may now be dispatched.
 */
export function PreorderHold({
  orderId,
  shipDate,
  onReleased,
}: {
  orderId: string;
  shipDate?: string | null;
  onReleased: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const label = formatShipDate(shipDate);

  return (
    <div className="space-y-1.5">
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
        <Clock className="h-3 w-3" /> Pre-order
      </span>
      {label && <p className="whitespace-nowrap text-xs font-medium text-amber-800">Ships {label}</p>}
      <div>
        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const res = await releasePreorder(orderId).catch(() => ({ error: "Connection problem. Try again." }));
              if (res?.error) setError(res.error);
              else onReleased();
            })
          }
          className="cursor-pointer whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-60"
        >
          {isPending ? "Releasing..." : "Release for shipping"}
        </button>
      </div>
      {error && <p className="max-w-[220px] text-xs text-red-600">{error}</p>}
    </div>
  );
}
