"use client";

import { sized } from "@/lib/imagekit";
import { BookOpen, Download } from "lucide-react";
import { downloadCsv } from "@/lib/csv";
import { paymentBucket } from "@/lib/order-payment";
import { refundedCopies } from "@/lib/parcels";
import { btnSecondary, card, tableTd, tableTh } from "./ui";
import type { Order, OrderItem } from "./OrdersManager";

export const bookKey = (item: OrderItem) => item.book_id ?? item.product_name;

type BookRow = {
  key: string;
  title: string;
  image: string | null;
  orders: number;
  copies: number;
  toSend: number;
  sent: number;
  unpaidCopies: number;
  value: number;
};

// "Confirmed" means paid online, or Cash on Delivery (which has to be sent before it is paid).
// Cancelled and failed orders are left out completely.
function summariseByBook(orders: Order[]): BookRow[] {
  const rows = new Map<string, BookRow>();
  for (const order of orders) {
    const bucket = paymentBucket(order);
    if (!bucket) continue;
    const confirmed = bucket === "paid" || order.payment_method === "cod";
    const sent = order.order_status === "shipped" || order.order_status === "delivered";
    const counted = new Set<string>();
    for (const item of order.order_items ?? []) {
      const key = bookKey(item);
      let row = rows.get(key);
      if (!row) {
        row = { key, title: item.product_name, image: item.books?.image_url ?? null, orders: 0, copies: 0, toSend: 0, sent: 0, unpaidCopies: 0, value: 0 };
        rows.set(key, row);
      }
      const quantity = (item.quantity || 1) - refundedCopies(order, item.id);
      if (quantity <= 0) continue;
      if (!confirmed) {
        row.unpaidCopies += quantity;
        continue;
      }
      row.copies += quantity;
      row.value += quantity * (Number(item.unit_price) || 0);
      if (sent) row.sent += quantity;
      else row.toSend += quantity;
      if (!counted.has(key)) {
        row.orders += 1;
        counted.add(key);
      }
    }
  }
  return [...rows.values()].sort((a, b) => b.copies - a.copies || b.unpaidCopies - a.unpaidCopies);
}

const money = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

export function BookWiseOrders({ orders, onViewOrders }: { orders: Order[]; onViewOrders: (key: string) => void }) {
  const rows = summariseByBook(orders);
  const total = (field: "copies" | "toSend" | "sent" | "unpaidCopies" | "value") => rows.reduce((sum, row) => sum + row[field], 0);

  const exportCsv = () =>
    downloadCsv(
      `Devanagari_Bookwise_${new Date().toISOString().split("T")[0]}.csv`,
      ["Book", "Orders", "Copies (Paid/COD)", "To Send", "Sent", "Payment Pending Copies", "Book Value"],
      rows.map((row) => [row.title, row.orders, row.copies, row.toSend, row.sent, row.unpaidCopies, row.value]),
    );

  return (
    <div className={card + " overflow-hidden"}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-3">
        <p className="text-sm text-gray-600">Copies ordered for each book. Cancelled and failed orders are not counted.</p>
        <button type="button" onClick={exportCsv} disabled={rows.length === 0} className={btnSecondary + " px-3 py-1.5 text-xs disabled:opacity-50"}>
          <Download className="mr-1.5 h-3.5 w-3.5" />
          Export book-wise CSV
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50/80">
            <tr>
              <th className={tableTh}>Book</th>
              <th className={tableTh}>Orders</th>
              <th className={tableTh}>Copies (Paid/COD)</th>
              <th className={tableTh}>To Send</th>
              <th className={tableTh}>Sent</th>
              <th className={tableTh}>Payment Pending</th>
              <th className={tableTh}>Book Value</th>
              <th className={tableTh}></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((row) => (
              <tr key={row.key} className="transition hover:bg-rose-50/30">
                <td className={tableTd}>
                  <div className="flex min-w-[220px] items-center gap-3">
                    <div className="flex h-12 w-9 shrink-0 items-center justify-center overflow-hidden rounded border border-gray-200 bg-gray-100 text-gray-300">
                      {row.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={sized(row.image, 200)} alt="" loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <BookOpen className="h-4 w-4" />
                      )}
                    </div>
                    <span className="whitespace-normal font-medium leading-relaxed text-gray-900">{row.title}</span>
                  </div>
                </td>
                <td className={tableTd}>{row.orders}</td>
                <td className={tableTd + " text-base font-bold text-gray-900"}>{row.copies}</td>
                <td className={tableTd + " font-semibold text-amber-700"}>{row.toSend}</td>
                <td className={tableTd + " text-emerald-700"}>{row.sent}</td>
                <td className={tableTd + " text-gray-400"}>{row.unpaidCopies}</td>
                <td className={tableTd + " font-semibold"}>{money(row.value)}</td>
                <td className={tableTd}>
                  <button type="button" onClick={() => onViewOrders(row.key)} className={btnSecondary + " whitespace-nowrap px-3 py-1.5 text-xs"}>
                    View orders
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-6 py-12 text-center text-sm text-gray-500">
                  No orders in this period.
                </td>
              </tr>
            )}
          </tbody>
          {rows.length > 1 && (
            <tfoot className="border-t-2 border-gray-200 bg-gray-50 font-bold text-gray-900">
              <tr>
                <td className={tableTd}>Total</td>
                <td className={tableTd}>—</td>
                <td className={tableTd}>{total("copies")}</td>
                <td className={tableTd}>{total("toSend")}</td>
                <td className={tableTd}>{total("sent")}</td>
                <td className={tableTd}>{total("unpaidCopies")}</td>
                <td className={tableTd}>{money(total("value"))}</td>
                <td className={tableTd}></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
