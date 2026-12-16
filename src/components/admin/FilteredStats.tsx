"use client";

import { X } from "lucide-react";
import { paymentBucket } from "@/lib/order-payment";
import { codReduction, droppedCopies } from "@/lib/parcels";
import { refundedTotal } from "@/lib/part-refunds";
import { bookKey } from "./BookWiseOrders";
import { card } from "./ui";
import type { Order } from "./OrdersManager";

const money = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;
const plural = (count: number) => `${count} order${count === 1 ? "" : "s"}`;

/** Totals for whatever the filters currently match. With a book selected, copies count only that book. */
export function FilteredStats({
  orders,
  bookFilter,
  filters,
  onClear,
}: {
  orders: Order[];
  bookFilter: string;
  filters: string[];
  onClear: () => void;
}) {
  let paidAmount = 0;
  let paidCount = 0;
  let unpaidAmount = 0;
  let unpaidCount = 0;
  let dropped = 0;
  let sent = 0;
  let copies = 0;
  let unpaidCopies = 0;
  const oneBook = bookFilter !== "all";

  for (const order of orders) {
    const bucket = paymentBucket(order);
    if (!bucket) {
      dropped += 1;
      continue;
    }
    const confirmed = bucket === "paid" || order.payment_method === "cod";
    let bookAmount = 0;
    for (const item of order.order_items ?? []) {
      if (oneBook && bookKey(item) !== bookFilter) continue;
      const quantity = (item.quantity || 1) - droppedCopies(order, item.id);
      bookAmount += quantity * (Number(item.unit_price) || 0);
      if (confirmed) copies += quantity;
      else unpaidCopies += quantity;
    }
    // With a book selected, other books in the same order must not be added to its amount.
    const amount = oneBook ? bookAmount : (Number(order.total_amount) || 0) - refundedTotal(order) - codReduction(order);
    if (bucket === "paid") {
      paidAmount += amount;
      paidCount += 1;
    } else {
      unpaidAmount += amount;
      unpaidCount += 1;
    }
    if (order.order_status === "shipped" || order.order_status === "delivered") sent += 1;
  }

  const tiles = [
    { label: "Orders", value: String(orders.length), sub: "Matching filters", color: "text-gray-900" },
    { label: oneBook ? "Paid (this book)" : "Paid Amount", value: money(paidAmount), sub: plural(paidCount), color: "text-emerald-700" },
    { label: oneBook ? "Unpaid (this book)" : "Unpaid Amount", value: money(unpaidAmount), sub: plural(unpaidCount), color: "text-orange-600" },
    { label: "Copies (Paid/COD)", value: String(copies), sub: `${unpaidCopies} payment pending`, color: "text-gray-900" },
    { label: "Shipped / Delivered", value: String(sent), sub: plural(sent), color: "text-indigo-700" },
    { label: "Cancelled / Failed", value: String(dropped), sub: "Not counted in amounts", color: "text-rose-600" },
  ];

  return (
    <div className={card + " space-y-3 border-rose-200 bg-rose-50/30 p-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-gray-900">Filtered Stats</span>
          {filters.map((filter) => (
            <span key={filter} className="max-w-[240px] truncate rounded-full border border-rose-200 bg-white px-2.5 py-0.5 text-xs font-medium text-gray-700">
              {filter}
            </span>
          ))}
        </div>
        <button type="button" onClick={onClear} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
          <X className="h-3.5 w-3.5" />
          Clear filters
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-lg border border-gray-200 bg-white px-3 py-2.5">
            <p className="text-xs text-gray-500">{tile.label}</p>
            <p className={`mt-0.5 text-lg font-bold tabular-nums [overflow-wrap:anywhere] ${tile.color}`}>{tile.value}</p>
            <p className="text-xs text-gray-400">{tile.sub}</p>
          </div>
        ))}
      </div>

      {oneBook && (
        <p className="text-xs text-gray-500">
          Amounts and copies are for the selected book only (book price × quantity). Delivery charges and coupon discounts are not included.
        </p>
      )}
    </div>
  );
}
