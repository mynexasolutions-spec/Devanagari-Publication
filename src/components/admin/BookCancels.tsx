"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban } from "lucide-react";
import { cancelBooks, undoBookCancel, type BookCancelResult } from "@/actions/book-cancel";
import { remainingQuantities } from "@/lib/parcels";
import { booksWorth } from "@/lib/part-refunds";
import { btnSecondary } from "./ui";
import type { Order } from "./OrdersManager";

const money = (value: number) => `₹${Number(value).toLocaleString("en-IN")}`;

/** Cancel individual books without returning money, shown in the order's payment details. */
export function BookCancels({ order }: { order: Order }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<Record<string, number>>({});
  const [result, setResult] = useState<BookCancelResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const cancellations = order.cancellations ?? [];
  const isCod = order.payment_method === "cod";
  const closed = order.order_status === "cancelled" || order.order_status === "payment_failed";
  const left = remainingQuantities(order);
  const items = (order.order_items ?? []).filter((item) => left[item.id] > 0);
  const canCancel =
    !closed &&
    order.order_status !== "delivered" &&
    order.shipment_status !== "processing" &&
    (isCod || order.payment_status === "paid") &&
    items.length > 0;

  if (!canCancel && !cancellations.length && !result) return null;

  const value = booksWorth(order, Number(order.discount_amount ?? 0), selection);
  const chosen = Object.values(selection).some((n) => n > 0);
  // Cancelling every book of an order that never shipped is what the order status "Cancelled" is for.
  const wouldEmpty =
    !order.shipments?.length && !order.awb_number && items.every((item) => (selection[item.id] ?? 0) === left[item.id]);

  const run = (action: () => Promise<BookCancelResult>) => {
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await action());
      } catch {
        setResult({ ok: false, message: "Connection problem. Refresh the page and check the order before trying again." });
      }
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <div className="contents">
      {cancellations.map((cancellation) => (
        <div key={cancellation.id} className="order-1 w-full space-y-1 rounded-md border border-rose-200 p-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">Cancelled, no refund</span>
            {!closed && !order.payment_status?.startsWith("refund") && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Put these books back on the order so they can be shipped?")) run(() => undoBookCancel(cancellation.id));
                }}
                disabled={isPending}
                className="font-semibold text-gray-700 underline disabled:opacity-60"
              >
                Undo
              </button>
            )}
          </div>
          <p className="text-gray-600">{cancellation.items.map((line) => `${line.name} × ${line.quantity}`).join(", ")}</p>
          {isCod && <p className="font-medium text-gray-900">{money(cancellation.amount)} not to be collected</p>}
        </div>
      ))}

      {canCancel && (
        <button
          type="button"
          onClick={() => {
            setSelection({});
            setResult(null);
            setOpen(true);
          }}
          disabled={isPending}
          className={btnSecondary + " order-2 flex-1 text-xs"}
        >
          <Ban className="mr-1.5 h-3.5 w-3.5" />
          Cancel a Book (no refund)
        </button>
      )}
      {result && (
        <p
          role="status"
          className={`order-3 w-full rounded-md border p-2.5 text-xs ${result.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}
        >
          {result.message}
        </p>
      )}

      {open && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.stopPropagation()}>
          <div role="dialog" aria-modal="true" aria-label="Cancel a book" className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg bg-white p-6 text-left shadow-xl">
            <h3 className="text-base font-semibold text-gray-900">Cancel a book (no refund)</h3>
            <p className="mt-1 text-xs text-gray-700">
              {order.order_number} · {order.customer_name ?? "Guest"}. Choose how many copies to cancel. Books already in a
              parcel are not listed.
            </p>

            <ul className="mt-4 divide-y divide-gray-100">
              {items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900">{item.product_name}</p>
                    <p className="text-xs text-gray-700">{money(item.unit_price)} each</p>
                  </div>
                  <select
                    aria-label={`Copies to cancel of ${item.product_name}`}
                    value={selection[item.id] ?? 0}
                    onChange={(e) => setSelection((prev) => ({ ...prev, [item.id]: Number(e.target.value) }))}
                    className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm"
                  >
                    {Array.from({ length: left[item.id] + 1 }, (_, n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>

            <div className="mt-3 rounded-md bg-gray-50 p-3 text-xs text-gray-700">
              {chosen && wouldEmpty ? (
                <p className="font-medium text-amber-800">
                  No book would be left to send. To cancel the whole order, change its status to &quot;Cancelled&quot;.
                </p>
              ) : isCod ? (
                <p>
                  These books will not be shipped, and <span className="font-semibold text-gray-900">{money(chosen ? value : 0)}</span> less
                  will be collected on delivery. Shipping and COD fee stay.
                </p>
              ) : (
                <p>
                  These books will not be shipped. <span className="font-semibold text-gray-900">No money is refunded</span>
                  {chosen ? ` (their value is ${money(value)})` : ""}. To return money, use &quot;Refund a Book&quot; instead.
                </p>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => setOpen(false)} disabled={isPending} className={btnSecondary}>
                Close
              </button>
              <button
                type="button"
                onClick={() => run(() => cancelBooks(order.id, selection))}
                disabled={isPending || !chosen || wouldEmpty}
                className="inline-flex items-center justify-center whitespace-nowrap rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {isPending ? "Cancelling..." : "Cancel Books"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
