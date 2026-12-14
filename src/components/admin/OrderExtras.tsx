"use client";

// Small helpers of the admin order view.

import { useState, useTransition } from "react";
import { Check, ChevronRight, Copy, History, RefreshCw } from "lucide-react";
import { verifyOrderPayment } from "@/actions/payments";
import { WhatsAppIcon } from "@/components/icons/WhatsAppIcon";
import type { Order } from "./OrdersManager";

export const isUnpaidOnline = (order: Order) =>
  order.payment_method === "online" && ["pending", "failed"].includes(order.payment_status);

const lastTen = (phone: string | null) => (phone ?? "").replace(/\D/g, "").slice(-10);

/** Other orders of the same customer, matched by phone or email. */
export function customerOrders(order: Order, all: Order[]): Order[] {
  const phone = lastTen(order.customer_phone);
  const email = (order.customer_email ?? "").trim().toLowerCase();
  return all.filter(
    (o) =>
      o.id !== order.id &&
      ((phone.length === 10 && lastTen(o.customer_phone) === phone) ||
        (email !== "" && (o.customer_email ?? "").trim().toLowerCase() === email))
  );
}

export function CopyButton({ text, label, iconOnly = false }: { text: string; label: string; iconOnly?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
      title={iconOnly ? label : undefined}
      aria-label={iconOnly ? (copied ? "Copied" : label) : undefined}
      className={
        iconOnly
          ? "inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-gray-600 hover:bg-white hover:text-gray-900 hover:shadow-sm"
          : "inline-flex cursor-pointer items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
      }
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
      {!iconOnly && (copied ? "Copied" : label)}
    </button>
  );
}

/** For an unpaid online order: ask PayU again, or write to the customer. */
export function UnpaidActions({
  order,
  related,
  onPaid,
}: {
  order: Order;
  related: Order[];
  onPaid: () => void;
}) {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, startChecking] = useTransition();

  const books = (order.order_items ?? []).map((item) => item.product_name);
  // The same book bought in another order means there is nothing to chase.
  const paidElsewhere = related.find(
    (o) => o.payment_status === "paid" && (o.order_items ?? []).some((item) => books.includes(item.product_name))
  );
  const phone = lastTen(order.customer_phone);
  const site = process.env.NEXT_PUBLIC_SITE_URL || (typeof window === "undefined" ? "" : window.location.origin);
  const reminder = `Hello ${order.customer_name || ""}, your Devanagari Publication order ${order.order_number} of Rs ${order.total_amount} (${books.join(", ")}) is not complete because the payment did not go through. You can order again here: ${site}/shop`;

  const check = () =>
    startChecking(async () => {
      setMessage(null);
      try {
        const result = await verifyOrderPayment(order.id);
        if ("error" in result) setMessage({ ok: false, text: result.error });
        else if (result.paid) {
          setMessage({ ok: true, text: "PayU confirms the payment. Order marked as paid." });
          onPaid();
        } else setMessage({ ok: false, text: result.message });
      } catch {
        setMessage({ ok: false, text: "Connection problem. Try again." });
      }
    });

  return (
    <div className="space-y-2">
      {paidElsewhere && (
        <p className="rounded-md bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800">
          Already paid for this book in {paidElsewhere.order_number}. No need to follow up.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={check}
          disabled={checking}
          className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
          {checking ? "Checking..." : "Check with PayU"}
        </button>
        {phone.length === 10 && !paidElsewhere && (
          <a
            href={`https://wa.me/91${phone}?text=${encodeURIComponent(reminder)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <WhatsAppIcon className="h-4 w-4" /> Send reminder
          </a>
        )}
      </div>
      {message && (
        <p role="status" className={`text-xs font-medium ${message.ok ? "text-emerald-700" : "text-gray-700"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

export function CustomerHistory({ orders, onOpen }: { orders: Order[]; onOpen: (order: Order) => void }) {
  if (!orders.length) return null;
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <h4 className="flex items-center gap-1.5 border-b border-gray-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600">
        <History className="h-3.5 w-3.5" />
        Other orders by this customer ({orders.length})
      </h4>
      <ul className="max-h-48 divide-y divide-gray-100 overflow-y-auto">
        {orders.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              onClick={() => onOpen(o)}
              className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left text-xs hover:bg-gray-50"
            >
              <span className="font-mono font-semibold text-gray-900">{o.order_number}</span>
              <span className="text-gray-600">{new Date(o.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
              <span className="ml-auto font-semibold tabular-nums text-gray-900">₹{o.total_amount}</span>
              <span className={`w-16 text-right font-semibold capitalize ${o.payment_status === "paid" ? "text-emerald-700" : "text-red-700"}`}>
                {o.payment_method === "cod" ? "COD" : o.payment_status}
              </span>
              <span className="hidden w-24 text-right capitalize text-gray-600 sm:block">{o.order_status.replace("_", " ")}</span>
              <ChevronRight className="h-3.5 w-3.5 text-gray-500" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
