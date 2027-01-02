"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, RotateCcw, X } from "lucide-react";
import { bulkRefundBooks } from "@/actions/part-refunds";
import { bulkRefundPlan, refundsEverything } from "@/lib/part-refunds";
import { bookKey } from "./BookWiseOrders";
import { btnSecondary } from "./ui";
import type { Order } from "./OrdersManager";

// A problem at PayU (no balance, no connection) would hit every further order too.
const MAX_FAILURES_IN_A_ROW = 3;

const money = (value: number) => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const btnRed =
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50";

type Row = {
  id: string;
  orderNumber: string;
  customer: string;
  books: string;
  selection: Record<string, number>;
  copies: number;
  amount: number;
  /** Nothing else is left on the order, so it is cancelled and its shipping charge goes back too. */
  whole: boolean;
};
type Outcome = Row & { ok: boolean; text: string };

/** Refunds chosen books in many orders at once. Only copies not sent yet; books already refunded are not listed. */
export function BulkRefundButton({
  orders,
  scope,
  initialBook,
}: {
  orders: Order[];
  scope: "selected" | "filtered" | "all";
  /** The book chosen in the page's book filter, ticked to begin with. */
  initialBook: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [books, setBooks] = useState<Set<string>>(new Set());
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  // The exact list being confirmed and then run, so a page refresh in between cannot change it.
  const [confirmed, setConfirmed] = useState<Row[] | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [stoppedItself, setStoppedItself] = useState(false);
  const stopRef = useRef(false);

  // Every book with copies that can be refunded in these orders.
  const bookOptions = useMemo(() => {
    const found = new Map<string, { title: string; copies: number }>();
    if (!open) return [];
    for (const order of orders) {
      const plan = bulkRefundPlan(order, () => true);
      if ("reason" in plan) continue;
      for (const item of order.order_items) {
        const copies = plan.selection[item.id] ?? 0;
        if (!copies) continue;
        const key = bookKey(item);
        found.set(key, { title: item.product_name, copies: (found.get(key)?.copies ?? 0) + copies });
      }
    }
    return [...found].sort((a, b) => a[1].title.localeCompare(b[1].title));
  }, [open, orders]);

  const { rows, skipped } = useMemo(() => {
    const rows: Row[] = [];
    const skipped = new Map<string, number>();
    if (!open || !books.size) return { rows, skipped };
    for (const order of orders) {
      if (!order.order_items?.some((item) => books.has(bookKey(item)))) continue;
      const plan = bulkRefundPlan(order, (item) => books.has(item.book_id ?? item.product_name));
      if ("reason" in plan) {
        skipped.set(plan.reason, (skipped.get(plan.reason) ?? 0) + 1);
        continue;
      }
      rows.push({
        id: order.id,
        orderNumber: order.order_number,
        customer: order.customer_name ?? "Guest",
        books: order.order_items.filter((item) => plan.selection[item.id]).map((item) => `${item.product_name} × ${plan.selection[item.id]}`).join(", "),
        ...plan,
        whole: refundsEverything(order, plan.selection),
      });
    }
    return { rows, skipped };
  }, [open, orders, books]);

  const chosen = rows.filter((row) => !unticked.has(row.id));
  const sum = (list: Row[]) => Math.round(list.reduce((total, row) => total + row.amount, 0) * 100) / 100;
  const copies = (list: Row[]) => list.reduce((total, row) => total + row.copies, 0);

  // Leaving the page would stop the run half way.
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const toggle = (set: Set<string>, key: string) => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    return next;
  };

  const show = () => {
    setBooks(new Set(initialBook ? [initialBook] : []));
    setUnticked(new Set());
    setConfirmed(null);
    setOutcomes(null);
    setOpen(true);
  };

  const close = () => {
    if (!running) setOpen(false);
  };

  const start = async (list: Row[]) => {
    stopRef.current = false;
    setStopping(false);
    setStoppedItself(false);
    setRunning(true);
    setOutcomes([]);
    const done: Outcome[] = [];
    let failures = 0;
    for (const row of list) {
      if (stopRef.current) break;
      let result: { ok: boolean; message: string };
      try {
        result = await bulkRefundBooks(row.id, row.selection, row.amount);
      } catch {
        result = { ok: false, message: "Connection problem. Check this order before trying again." };
      }
      done.push({ ...row, ok: result.ok, text: result.message });
      setOutcomes([...done]);
      failures = result.ok ? 0 : failures + 1;
      if (failures >= MAX_FAILURES_IN_A_ROW && done.length < list.length) {
        setStoppedItself(true);
        break;
      }
    }
    setRunning(false);
    router.refresh();
  };

  const paid = outcomes?.filter((o) => o.ok) ?? [];
  const failed = outcomes?.filter((o) => !o.ok) ?? [];
  const total = confirmed?.length ?? 0;
  const wholeOrders = confirmed?.filter((row) => row.whole).length ?? 0;

  return (
    <>
      <button type="button" onClick={show} className={btnSecondary}>
        <RotateCcw className="mr-2 h-4 w-4" />
        Bulk Refund
      </button>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Bulk refund"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6 text-left shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Refund books in many orders</h3>
                <p className="mt-1 text-xs text-gray-700">
                  {scope === "selected"
                    ? `Looking only in the ${plural(orders.length, "order")} you selected.`
                    : scope === "filtered"
                      ? `Looking only in the ${plural(orders.length, "order")} matching the filters on the page.`
                      : `Looking in all ${plural(orders.length, "order")}.`}{" "}
                  Only copies not sent yet are refunded.
                </p>
              </div>
              <button type="button" onClick={close} disabled={running} aria-label="Close" className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-40">
                <X className="h-5 w-5" />
              </button>
            </div>

            {outcomes ? (
              <>
                <div className="mt-4 flex items-center justify-between text-sm font-medium text-gray-900">
                  <span role="status" className="inline-flex items-center gap-2">
                    {running && <Loader2 className="h-4 w-4 animate-spin" />}
                    {running ? (stopping ? "Stopping after this order..." : "Refunding...") : outcomes.length < total ? "Stopped" : "Finished"}
                  </span>
                  <span className="tabular-nums">
                    {outcomes.length} / {total}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${(outcomes.length / Math.max(1, total)) * 100}%` }} />
                </div>
                <p className="mt-2 flex flex-wrap gap-4 text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {paid.length} refunds started ({money(sum(paid))})
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                    <AlertCircle className="h-3.5 w-3.5" /> {failed.length} not done
                  </span>
                </p>
                {stoppedItself && (
                  <p role="alert" className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    Stopped because {MAX_FAILURES_IN_A_ROW} orders in a row did not go through. {plural(total - outcomes.length, "order")} not tried. See the reason
                    below (for example, too little balance at PayU), then start again.
                  </p>
                )}
                {failed.length > 0 && (
                  <ul className="mt-3 max-h-56 divide-y divide-gray-100 overflow-y-auto rounded-md border border-red-100 text-xs">
                    {failed.map((o) => (
                      <li key={o.id} className="px-3 py-2">
                        <span className="font-mono font-semibold text-gray-900">{o.orderNumber}</span>
                        <span className="text-red-700"> — {o.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {!running && paid.length > 0 && (
                  <p className="mt-3 text-xs text-gray-700">The money usually reaches customers in 5-7 working days. Each order shows its refund status.</p>
                )}
                <div className="mt-5 flex justify-end">
                  {running ? (
                    <button
                      type="button"
                      onClick={() => {
                        stopRef.current = true;
                        setStopping(true);
                      }}
                      disabled={stopping}
                      className={btnSecondary}
                    >
                      Stop after this order
                    </button>
                  ) : (
                    <button type="button" onClick={close} className={btnSecondary}>
                      Close
                    </button>
                  )}
                </div>
              </>
            ) : confirmed ? (
              <>
                <div role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                  <p className="font-semibold">
                    {money(sum(confirmed))} will go back to customers for {plural(copies(confirmed), "copy", "copies")} in {plural(confirmed.length, "order")}.
                  </p>
                  <p className="mt-1">This cannot be undone. The refunded books will not be shipped.</p>
                  {wholeOrders > 0 && (
                    <p className="mt-1">
                      {plural(wholeOrders, "order")} will have no book left: the shipping charge is returned too and the order is cancelled.
                    </p>
                  )}
                </div>
                <p className="mt-3 text-xs text-gray-700">Keep this page open until it finishes. It takes a few seconds for each order.</p>
                <div className="mt-5 flex justify-end gap-3">
                  <button type="button" onClick={() => setConfirmed(null)} className={btnSecondary}>
                    Back
                  </button>
                  <button type="button" onClick={() => start(confirmed)} className={btnRed}>
                    Yes, refund {money(sum(confirmed))}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-gray-600">1. Books to refund</p>
                {bookOptions.length ? (
                  <ul className="mt-2 max-h-44 divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-200">
                    {bookOptions.map(([key, book]) => (
                      <li key={key}>
                        <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50">
                          <input type="checkbox" checked={books.has(key)} onChange={() => setBooks((prev) => toggle(prev, key))} className="h-4 w-4 shrink-0" />
                          <span className="min-w-0 flex-1 text-gray-900">{book.title}</span>
                          <span className="shrink-0 text-xs text-gray-700">{book.copies} not sent</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-gray-700">These orders have no paid book left that can be refunded in bulk.</p>
                )}

                {books.size > 0 && (
                  <>
                    <div className="mt-5 flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">2. Orders ({chosen.length} of {rows.length})</p>
                      {rows.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setUnticked(chosen.length ? new Set(rows.map((row) => row.id)) : new Set())}
                          className="text-xs font-semibold text-brand-600 hover:underline"
                        >
                          {chosen.length ? "Untick all" : "Tick all"}
                        </button>
                      )}
                    </div>
                    {rows.length > 0 && (
                      <ul className="mt-2 max-h-64 divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-200">
                        {rows.map((row) => (
                          <li key={row.id}>
                            <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-xs hover:bg-gray-50">
                              <input
                                type="checkbox"
                                checked={!unticked.has(row.id)}
                                onChange={() => setUnticked((prev) => toggle(prev, row.id))}
                                className="mt-0.5 h-4 w-4 shrink-0"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="font-mono font-semibold text-gray-900">{row.orderNumber}</span>
                                <span className="text-gray-700"> · {row.customer}</span>
                                <span className="block text-gray-700">{row.books}</span>
                                {row.whole && <span className="block text-amber-800">No other book left: order is cancelled, shipping returned</span>}
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums text-gray-900">{money(row.amount)}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                    {skipped.size > 0 && (
                      <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                        <p className="font-semibold">Orders with these books that are not listed:</p>
                        <ul className="mt-1 list-disc pl-4">
                          {[...skipped].map(([reason, count]) => (
                            <li key={reason}>
                              {reason}: {count}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p className="mt-3 text-xs text-gray-700">Book price less its share of any coupon. Shipping is returned only when no book is left on the order.</p>
                  </>
                )}

                <div className="mt-5 flex justify-end gap-3">
                  <button type="button" onClick={close} className={btnSecondary}>
                    Cancel
                  </button>
                  <button type="button" onClick={() => setConfirmed(chosen)} disabled={!chosen.length} className={btnRed}>
                    {chosen.length ? `Refund ${plural(chosen.length, "order")} (${money(sum(chosen))})` : "Refund"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
