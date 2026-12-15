"use client";

import { useContext, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Download, Loader2, X } from "lucide-react";
import { markIccBulkSent } from "@/actions/icc";
import { downloadCsv } from "@/lib/csv";
import { BULK_HEADERS, BULK_MAX_BOOKS, bulkBlocker, bulkSelection, buildBulkRows, shipmentId, type BulkBox, type BulkOrder, type ItemFilter } from "@/lib/icc-bulk-csv";
import { ShippingDefaultsContext } from "./ShippingDefaultsContext";
import { btnPrimary, btnSecondary } from "./ui";

// The Shipment IDs are the ones listed under Settings > Shipping ID in the Indian Courier panel. Each can be used
// once, so the number to start from is remembered in this browser and moves on after every download.
const PREFIX_KEY = "icc-bulk-prefix";
const NEXT_KEY = "icc-bulk-next";
const DEFAULT_PREFIX = "U26120858-P0000-";

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing: the number just is not remembered.
  }
};

/** Downloads the given orders as Bulk_Booking.csv, in the layout of Indian Courier's bulk upload. */
export function IccBulkCsvButton({ orders, selected, only, bookTitle }: { orders: BulkOrder[]; selected: boolean; only?: ItemFilter; bookTitle?: string }) {
  const defaults = useContext(ShippingDefaultsContext);
  const [open, setOpen] = useState(false);
  const [prefix, setPrefix] = useState(DEFAULT_PREFIX);
  const [start, setStart] = useState("1");
  const [box, setBox] = useState<BulkBox>({ weight: "", length: "", height: "", breadth: "" });
  const router = useRouter();
  // Recording the orders as sent is what lets their AWBs come back by themselves and keeps them out of the next file.
  const [record, setRecord] = useState(true);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ written: number; error?: string; failed: { order: string; reason: string }[] } | null>(null);

  const ready = useMemo(() => orders.filter((order) => !bulkBlocker(order, only)), [orders, only]);
  const skipped = useMemo(() => {
    const reasons = new Map<string, number>();
    for (const order of orders) {
      const reason = bulkBlocker(order, only);
      if (reason) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    }
    return reasons;
  }, [orders, only]);
  const longOrders = ready.filter((order) => (order.order_items ?? []).length > BULK_MAX_BOOKS).length;
  const codOrders = ready.filter((order) => order.payment_method === "cod").length;
  const preorders = ready.filter((order) => (order as { is_preorder?: boolean | null }).is_preorder).length;

  const startNumber = Number(start);
  const startValid = Number.isInteger(startNumber) && startNumber >= 1 && startNumber <= 999999;
  const prefixValid = /^[A-Za-z0-9-]{1,40}$/.test(prefix);
  const boxValid = Object.values(box).every((value) => /^\d{1,3}(\.\d{1,3})?$/.test(value) && Number(value) > 0);
  const canDownload = ready.length > 0 && startValid && prefixValid && boxValid;

  const openDialog = () => {
    setPrefix(read(PREFIX_KEY) || DEFAULT_PREFIX);
    setStart(read(NEXT_KEY) || "1");
    setBox({ weight: defaults.weight, length: defaults.length, height: defaults.height, breadth: defaults.width });
    setReport(null);
    setOpen(true);
  };

  const close = () => {
    if (busy) return;
    setOpen(false);
    setReport(null);
  };

  const download = async () => {
    setBusy(true);
    setReport(null);
    try {
      let listed = ready;
      let references: Map<string, string> | undefined;
      const failed: { order: string; reason: string }[] = [];
      let error: string | undefined;

      if (record) {
        // A few at a time, so one slow request never covers hundreds of orders.
        references = new Map();
        const names = new Map(ready.map((order) => [order.id, order.order_number]));
        for (let i = 0; i < ready.length && !error; i += 20) {
          const result = await markIccBulkSent(ready.slice(i, i + 20).map((order) => ({ id: order.id, items: bulkSelection(order, only) })));
          error = result.error;
          for (const item of result.sent) references.set(item.id, item.reference);
          for (const item of result.failed) failed.push({ order: names.get(item.id) ?? item.id, reason: item.reason });
        }
        // Only what was recorded goes into the file, so the website and the file always agree.
        listed = ready.filter((order) => references!.has(order.id));
      }

      const result = buildBulkRows(listed, { prefix, start: startNumber, box, references, only });
      if (result.rows.length) {
        // Their upload reads the first line as the column names, so no byte-order mark is written.
        downloadCsv("Bulk_Booking.csv", BULK_HEADERS, result.rows, { bom: false });
        write(PREFIX_KEY, prefix);
        write(NEXT_KEY, String(result.next));
      }
      setReport({ written: result.rows.length, error, failed });
      router.refresh();
    } catch {
      setReport({ written: 0, error: "Connection problem. Check which orders were recorded before trying again.", failed: [] });
    }
    setBusy(false);
  };

  const field = (label: string, value: string, onChange: (next: string) => void, invalid = false) => (
    <label className="text-xs font-medium text-gray-600">
      {label}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`mt-1 w-full rounded-md border px-2 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-1 ${
          invalid ? "border-red-400 focus:border-red-500 focus:ring-red-500" : "border-gray-300 focus:border-brand-500 focus:ring-brand-500"
        }`}
      />
    </label>
  );

  return (
    <>
      <button type="button" onClick={openDialog} className={btnSecondary} title="Orders in the layout of Indian Courier's bulk booking upload">
        <Download className="mr-2 h-4 w-4" />
        Bulk_Booking.csv ({orders.length})
      </button>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Bulk booking file for Indian Courier"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-6 text-left shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Bulk_Booking.csv for Indian Courier</h3>
                <p className="mt-1 text-xs text-gray-500">
                  {selected ? "The selected orders" : "The orders matching the filters"}, in the layout of their bulk upload.
                </p>
              </div>
              <button type="button" onClick={close} disabled={busy} aria-label="Close" className="rounded p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-40">
                <X className="h-5 w-5" />
              </button>
            </div>

            {report ? (
              <div className="mt-4 space-y-3 text-sm">
                {report.written > 0 && (
                  <p className="flex items-start gap-2 rounded-md bg-emerald-50 p-3 font-medium text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    Bulk_Booking.csv downloaded with {report.written} orders.
                    {record && " They are recorded as sent to Indian Courier; upload the file in their panel."}
                  </p>
                )}
                {report.error && (
                  <p className="flex items-start gap-2 rounded-md bg-red-50 p-3 text-red-700">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    {report.error}
                  </p>
                )}
                {report.failed.length > 0 && (
                  <div className="rounded-md border border-red-100 p-3 text-xs">
                    <p className="font-semibold text-red-700">Not in the file ({report.failed.length}):</p>
                    <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-4 text-gray-700">
                      {report.failed.map((item) => (
                        <li key={item.order}>
                          <span className="font-mono font-semibold">{item.order}</span>: {item.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-xs text-gray-600">
                  Once the labels and AWBs are made in their panel, press &quot;Sync tracking&quot; (or open an order and press &quot;Check for AWB&quot;). The AWB and status then appear here.
                </p>
                <div className="flex justify-end">
                  <button type="button" onClick={close} className={btnPrimary}>
                    Done
                  </button>
                </div>
              </div>
            ) : (
            <>
            <p className="mt-4 rounded-md bg-gray-50 p-3 text-sm text-gray-800">
              <span className="font-semibold">{ready.length}</span> of {orders.length} orders go into the file.
            </p>

            {only && (
              <p className="mt-3 rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">
                Only the copies of {bookTitle ?? "the chosen book"} still to send go into the file. The other books of these orders stay to be sent later,
                as a separate parcel with its own order number.
              </p>
            )}
            {skipped.size > 0 && (
              <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <p className="font-semibold">Left out ({orders.length - ready.length}):</p>
                <ul className="mt-1 list-disc pl-4">
                  {[...skipped].map(([reason, count]) => (
                    <li key={reason}>
                      {reason}: {count}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {longOrders > 0 && (
              <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                {longOrders} orders have more than {BULK_MAX_BOOKS} books. Only the first {BULK_MAX_BOOKS} are listed for them.
              </p>
            )}
            {preorders > 0 && (
              <p className="mt-3 rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">
                {preorders} of these are pre-orders. They are released for shipping when recorded, as in Ship Selected.
              </p>
            )}
            {codOrders > 0 && (
              <p className="mt-3 rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">
                {codOrders} Cash on Delivery orders are marked COD with their full amount.
              </p>
            )}

            <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">Shipment IDs</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <div className="col-span-2">{field("Prefix (from Settings > Shipping ID)", prefix, setPrefix, !prefixValid)}</div>
              {field("Start from", start, setStart, !startValid)}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {startValid && prefixValid ? (
                <>
                  Uses {shipmentId(prefix, startNumber)}
                  {ready.length > 1 ? ` to ${shipmentId(prefix, startNumber + ready.length - 1)}` : ""}. Each ID works once, so the next file starts after these.
                </>
              ) : (
                "Enter a prefix (letters, digits, dashes) and a number from 1."
              )}
            </p>

            <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">Box for every parcel</p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {field("Weight kg", box.weight, (weight) => setBox({ ...box, weight }))}
              {field("Length cm", box.length, (length) => setBox({ ...box, length }))}
              {field("Breadth cm", box.breadth, (breadth) => setBox({ ...box, breadth }))}
              {field("Height cm", box.height, (height) => setBox({ ...box, height }))}
            </div>

            <label className="mt-4 flex cursor-pointer items-start gap-2 text-xs text-gray-700">
              <input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} disabled={busy} className="mt-0.5" />
              <span>
                <span className="font-semibold text-gray-900">Record these orders as sent to Indian Courier.</span> Their AWB and status then come back here by
                themselves, and the orders are left out of the next file and of Ship Selected. Untick it only for a trial file; the orders then stay as unfulfilled.
              </span>
            </label>

            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={close} disabled={busy} className={btnSecondary}>
                Cancel
              </button>
              <button type="button" onClick={download} disabled={!canDownload || busy} className={btnPrimary + " disabled:opacity-50"}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {busy ? "Working..." : `Download ${ready.length} orders`}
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
