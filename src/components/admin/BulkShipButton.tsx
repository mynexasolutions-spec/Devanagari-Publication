"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { ShippingDefaultsContext } from "./ShippingDefaultsContext";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Truck, X } from "lucide-react";
import { bulkShipOrder, checkRatesAction, type BulkCourier } from "@/actions/shipments";
import type { CourierRate } from "@/lib/ithink";
import { PARTNER_IDS, PARTNERS, type ShippingPartner } from "@/lib/partners";
import { remainingQuantities } from "@/lib/parcels";
import { bulkSelection, type ItemFilter } from "@/lib/icc-bulk-csv";
import { PRESETS } from "./CreateShipmentButton";
import { btnPrimary, btnSecondary } from "./ui";
import type { Order } from "./OrdersManager";

// Indian Courier allows 50 requests in 5 minutes.
const ICC_GAP_MS = 6500;

type Box = { length: string; width: string; height: string; weight: string };
type Outcome = { id: string; orderNumber: string; ok: boolean; text: string };

/** Why an order is left out of a "Ship Selected" run, or null if it can go. The server checks again. */
function blocker(order: Order, partner: ShippingPartner, only?: ItemFilter): string | null {
  if (partner === "icc" && order.payment_method === "cod") return "Cash on Delivery (ship with iThink)";
  if (order.order_status === "cancelled" || order.order_status === "payment_failed") return "Cancelled or failed";
  if (order.payment_status?.startsWith("refund")) return "Refunded";
  if (order.payment_method !== "cod" && order.payment_status !== "paid") return "Not paid";
  if (order.shipping_method === "express") return "Express (ship one by one)";
  if (order.shipment_status === "processing") return "Shipment in progress";
  // With a book chosen in the filter, only that book counts as still to send.
  const left = remainingQuantities(order);
  const toSend = (order.order_items ?? []).some((item) => (!only || only(item)) && (left[item.id] ?? 0) > 0);
  if (!toSend) return "Already shipped";
  return null;
}

/** Creates a shipment for each selected order, one after another, and reports how each went. */
export function BulkShipButton({
  orders,
  onShipped,
  only,
  bookTitle,
}: {
  orders: Order[];
  onShipped: (ids: string[]) => void;
  /** The book chosen in the filter: only its copies are shipped. Without it every book still to send goes. */
  only?: ItemFilter;
  bookTitle?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const defaults = useContext(ShippingDefaultsContext);
  const [partner, setPartner] = useState<ShippingPartner>(defaults.provider);
  const viaIcc = partner === "icc";
  const [box, setBox] = useState<Box>({ length: defaults.length, width: defaults.width, height: defaults.height, weight: defaults.weight });
  const [running, setRunning] = useState(false);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const stopRef = useRef(false);
  const [stopping, setStopping] = useState(false);
  // Couriers as quoted for one of the selected orders; -1 means iThink chooses.
  const [rates, setRates] = useState<{ list: CourierRate[]; orderNumber: string } | null>(null);
  const [ratesState, setRatesState] = useState<{ loading: boolean; error: string }>({ loading: false, error: "" });
  const [pick, setPick] = useState(-1);
  const [fallback, setFallback] = useState(true);

  const changeBox = (next: Box) => {
    setBox(next);
    // Prices depend on the weight, so the list is out of date.
    setRates(null);
    setPick(-1);
  };

  const loadCouriers = async () => {
    setRatesState({ loading: true, error: "" });
    const form = new FormData();
    for (const [key, value] of Object.entries(box)) form.set(key, value);
    let lastError = "No courier list came back.";
    // A short address on one order fails the check, so a few orders are tried.
    for (const order of ready.slice(0, 3)) {
      try {
        const result = await checkRatesAction(order.id, form);
        if ("error" in result) {
          lastError = result.error;
          continue;
        }
        setRates({ list: result.rates, orderNumber: order.order_number });
        setPick(-1);
        setRatesState({ loading: false, error: result.rates.length ? "" : "No courier serves this order's pincode." });
        return;
      } catch {
        lastError = "Connection problem. Try again.";
      }
    }
    setRatesState({ loading: false, error: lastError });
  };

  const picked = rates && pick >= 0 ? rates.list[pick] : null;
  const choice: BulkCourier | null = picked
    ? { courier: picked.courier.toLowerCase(), serviceType: picked.serviceType ?? "", fallback }
    : null;

  const ready = orders.filter((order) => !blocker(order, partner, only));
  const skipped = new Map<string, number>();
  for (const order of orders) {
    const reason = blocker(order, partner, only);
    if (reason) skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
  }
  const preorders = ready.filter((order) => order.is_preorder).length;
  const boxValid = Object.values(box).every((value) => Number(value) > 0);

  // Leaving the page would stop the run half way.
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const start = async () => {
    // Fixed at the start, so a page refresh in between cannot change the list.
    const list = ready.map((order) => ({ id: order.id, orderNumber: order.order_number, items: bulkSelection(order, only) }));
    stopRef.current = false;
    setStopping(false);
    setRunning(true);
    const done: Outcome[] = [];
    setOutcomes([]);
    for (const order of list) {
      if (viaIcc && done.length) await new Promise((resolve) => setTimeout(resolve, ICC_GAP_MS));
      if (stopRef.current) break;
      let outcome: Outcome;
      try {
        const result = await bulkShipOrder(order.id, box, viaIcc ? null : choice, partner, order.items);
        // Past their request limit every further order would fail too.
        if (viaIcc && "error" in result && result.error.includes("50 requests")) stopRef.current = true;
        outcome = "error" in result
          ? { ...order, ok: false, text: result.error }
          : { ...order, ok: true, text: `${viaIcc ? "Sent, to be booked" : `AWB ${result.waybill ?? "assigned"}`}${result.note ? ` (${result.note})` : ""}` };
      } catch {
        outcome = { ...order, ok: false, text: "Connection problem. Check this order before trying again." };
      }
      done.push(outcome);
      setOutcomes([...done]);
    }
    setRunning(false);
    onShipped(done.filter((o) => o.ok).map((o) => o.id));
    router.refresh();
  };

  const close = () => {
    if (running) return;
    setOpen(false);
    setOutcomes(null);
  };

  const shipped = outcomes?.filter((o) => o.ok).length ?? 0;
  const failed = outcomes?.filter((o) => !o.ok) ?? [];
  const field = (key: keyof Box, label: string) => (
    <label className="text-xs font-medium text-gray-600">
      {label}
      <input
        type="number"
        min="0"
        step="0.1"
        value={box[key]}
        disabled={running || outcomes !== null}
        onChange={(e) => changeBox({ ...box, [key]: e.target.value })}
        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      />
    </label>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPartner(defaults.provider);
          setOpen(true);
        }}
        className={btnPrimary + " px-3 py-1.5 text-xs"}
      >
        <Truck className="mr-1.5 h-3.5 w-3.5" />
        Ship Selected ({orders.length})
      </button>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Ship selected orders"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-6 text-left shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Ship {ready.length} orders through {PARTNERS[partner].short}</h3>
                <p className="mt-1 text-xs text-gray-500">
                  {only
                    ? `Each order goes as one parcel with only the copies of ${bookTitle ?? "the chosen book"} still to send. Its other books stay to be sent later.`
                    : "Each order goes as one parcel with every book still to send."}
                </p>
              </div>
              <button type="button" onClick={close} disabled={running} aria-label="Close" className="rounded p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-40">
                <X className="h-5 w-5" />
              </button>
            </div>

            {outcomes === null && (
              <div className="mt-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Shipping partner">
                {PARTNER_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={partner === id}
                    onClick={() => setPartner(id)}
                    className={`rounded-md border px-3 py-2 text-left text-xs font-semibold ${
                      partner === id ? "border-brand-500 bg-brand-50 text-gray-900" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
                    }`}
                  >
                    {PARTNERS[id].label}
                    {id === defaults.provider && <span className="ml-1 font-normal text-gray-500">(default)</span>}
                  </button>
                ))}
              </div>
            )}

            {skipped.size > 0 && (
              <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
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

            {outcomes === null ? (
              <>
                <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">Box for every parcel</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => changeBox({ length: preset.length, width: preset.width, height: preset.height, weight: preset.weight })}
                      className={btnSecondary + " px-2.5 py-1 text-xs"}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-4 gap-2">
                  {field("length", "Length cm")}
                  {field("width", "Width cm")}
                  {field("height", "Height cm")}
                  {field("weight", "Weight kg")}
                </div>
                {viaIcc ? (
                  <p className="mt-4 rounded-md border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900">
                    The orders reach your Indian Courier panel as &quot;Not Booked&quot;. Choose couriers and book them there.
                  </p>
                ) : (
                <>
                <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">Courier</p>
                <div className="mt-2 space-y-1.5 text-sm">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="bulk-courier" checked={pick === -1} onChange={() => setPick(-1)} />
                    <span>
                      <span className="font-medium text-gray-900">Auto</span>
                      <span className="text-xs text-gray-500"> — iThink chooses by your courier priority</span>
                    </span>
                  </label>
                  {rates?.list.map((rate, index) => (
                    <label key={`${rate.courier}-${rate.serviceType ?? ""}`} className="flex cursor-pointer items-center gap-2">
                      <input type="radio" name="bulk-courier" checked={pick === index} onChange={() => setPick(index)} />
                      <span className="font-medium text-gray-900">{rate.courier}</span>
                      <span className="text-xs text-gray-500">
                        {rate.serviceType ?? ""} · ₹{rate.rate.toFixed(0)}
                        {rate.deliveryTat ? ` · ${rate.deliveryTat} days` : ""}
                      </span>
                    </label>
                  ))}
                </div>
                {!rates && (
                  <button
                    type="button"
                    onClick={loadCouriers}
                    disabled={ratesState.loading || !ready.length || !boxValid}
                    className={btnSecondary + " mt-2 px-2.5 py-1 text-xs disabled:opacity-50"}
                  >
                    {ratesState.loading ? "Checking couriers..." : "Choose a courier instead"}
                  </button>
                )}
                {ratesState.error && <p className="mt-2 text-xs text-red-600">{ratesState.error}</p>}
                {rates && (
                  <p className="mt-2 text-xs text-gray-500">
                    Prices are for order {rates.orderNumber}&apos;s pincode; other pincodes cost a little more or less.
                  </p>
                )}
                {picked && (
                  <label className="mt-2 flex cursor-pointer items-start gap-2 text-xs text-gray-700">
                    <input type="checkbox" checked={fallback} onChange={(e) => setFallback(e.target.checked)} className="mt-0.5" />
                    <span>
                      Where {picked.courier} does not deliver, let iThink choose the courier. Unticked, those orders are left unshipped and listed.
                    </span>
                  </label>
                )}
                </>
                )}

                {preorders > 0 && (
                  <p className="mt-3 text-xs text-gray-600">{preorders} of these are pre-orders. They are released for shipping as they go.</p>
                )}
                <p className="mt-2 text-xs text-gray-600">Keep this page open until it finishes (about {viaIcc ? 7 : 3} seconds an order).</p>
                <div className="mt-5 flex justify-end gap-3">
                  <button type="button" onClick={close} className={btnSecondary}>
                    Cancel
                  </button>
                  <button type="button" onClick={start} disabled={!ready.length || !boxValid} className={btnPrimary + " disabled:opacity-50"}>
                    Ship {ready.length} orders
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mt-4">
                  <div className="flex items-center justify-between text-sm font-medium text-gray-900">
                    <span className="inline-flex items-center gap-2">
                      {running && <Loader2 className="h-4 w-4 animate-spin" />}
                      {running ? (stopping ? "Stopping after this order..." : "Shipping...") : stopping ? "Stopped" : "Finished"}
                    </span>
                    <span className="tabular-nums">
                      {outcomes.length} / {ready.length}
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full bg-brand-600 transition-all" style={{ width: `${(outcomes.length / Math.max(1, ready.length)) * 100}%` }} />
                  </div>
                  <p className="mt-2 flex flex-wrap gap-4 text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> {shipped} {viaIcc ? "sent" : "shipped"}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                      <AlertCircle className="h-3.5 w-3.5" /> {failed.length} failed
                    </span>
                  </p>
                </div>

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

                <div className="mt-5 flex justify-end gap-3">
                  {running ? (
                    <button type="button" 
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
            )}
          </div>
        </div>
      )}
    </>
  );
}
