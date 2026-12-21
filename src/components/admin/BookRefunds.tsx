"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { checkBookRefunds, refundBooks, type PartRefundResult } from "@/actions/part-refunds";
import { remainingQuantities, type PartRefund } from "@/lib/parcels";
import { partRefundAmount, refundableQuantities, refundsEverything } from "@/lib/part-refunds";
import { btnSecondary } from "./ui";
import type { Order } from "./OrdersManager";

const money = (value: number) => `₹${Number(value).toLocaleString("en-IN")}`;

const STATUS: Record<PartRefund["status"], { label: string; cls: string }> = {
  processing: { label: "Checking", cls: "bg-amber-50 text-amber-800" },
  pending: { label: "Refund started", cls: "bg-violet-50 text-violet-700" },
  completed: { label: "Refunded", cls: "bg-emerald-50 text-emerald-700" },
  failed: { label: "Failed, not paid", cls: "bg-red-50 text-red-700" },
};

/** Refund for individual books, shown in the order's payment details. */
export function BookRefunds({ order }: { order: Order }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<Record<string, number>>({});
  const [result, setResult] = useState<PartRefundResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const refunds = order.part_refunds ?? [];
  const left = refundableQuantities(order);
  const unshipped = remainingQuantities(order);
  const items = (order.order_items ?? []).filter((item) => left[item.id] > 0);
  const canRefund =
    order.payment_method === "online" &&
    order.payment_status === "paid" &&
    Boolean(order.payment_id) &&
    order.shipment_status !== "processing" &&
    !refunds.some((r) => r.status === "processing") &&
    items.length > 0;
  const unfinished = refunds.some((r) => r.status === "processing" || r.status === "pending");

  if (!canRefund && !refunds.length && !result) return null;

  const amount = partRefundAmount(order, Number(order.total_amount), Number(order.discount_amount ?? 0), selection);
  const chosen = Object.values(selection).some((n) => n > 0);

  const run = (action: () => Promise<PartRefundResult>) => {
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
      {refunds.map((refund) => (
        <div key={refund.id} className="order-1 w-full space-y-1 rounded-md border border-gray-200 p-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-gray-900">{money(refund.amount)}</span>
            <span className={`rounded px-1.5 py-0.5 font-medium ${STATUS[refund.status].cls}`}>{STATUS[refund.status].label}</span>
          </div>
          <p className="text-gray-600">{refund.items.map((line) => `${line.name} × ${line.quantity}`).join(", ")}</p>
        </div>
      ))}

      {canRefund && (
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
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
          Refund a Book
        </button>
      )}
      {unfinished && (
        <button type="button" onClick={() => run(() => checkBookRefunds(order.id))} disabled={isPending} className={btnSecondary + " order-2 flex-1 text-xs"}>
          {isPending ? "Checking..." : "Check Status"}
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
          <div role="dialog" aria-modal="true" aria-label="Refund a book" className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-lg bg-white p-6 text-left shadow-xl">
            <h3 className="text-base font-semibold text-gray-900">Refund a book</h3>
            <p className="mt-1 text-xs text-gray-700">
              {order.order_number} · {order.customer_name ?? "Guest"}. Choose how many copies to refund.
            </p>

            <ul className="mt-4 divide-y divide-gray-100">
              {items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900">{item.product_name}</p>
                    <p className="text-xs text-gray-700">
                      {money(item.unit_price)} each
                      {left[item.id] > unshipped[item.id] && ` · ${left[item.id] - unshipped[item.id]} already sent`}
                    </p>
                  </div>
                  <select
                    aria-label={`Copies to refund of ${item.product_name}`}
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

            <div className="mt-3 rounded-md bg-gray-50 p-3">
              <div className="flex items-center justify-between text-sm font-semibold text-gray-900">
                <span>Refund amount</span>
                <span>{money(chosen ? amount : 0)}</span>
              </div>
              <p className="mt-1 text-xs text-gray-700">
                {chosen && refundsEverything(order, selection)
                  ? "No book is left, so the whole remaining amount (with shipping) is returned and the order is cancelled."
                  : "Book price less its share of any coupon. Shipping is not returned. Copies not yet shipped are refunded first and will not be shipped. For a copy already sent, only the money goes back."}
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => setOpen(false)} disabled={isPending} className={btnSecondary}>
                Close
              </button>
              <button
                type="button"
                onClick={() => run(() => refundBooks(order.id, selection))}
                disabled={isPending || !chosen || amount <= 0}
                className="inline-flex items-center justify-center whitespace-nowrap rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {isPending ? "Refunding..." : chosen ? `Refund ${money(amount)}` : "Refund"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
