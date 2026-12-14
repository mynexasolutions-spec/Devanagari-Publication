"use client";

import { useContext, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ShippingDefaultsContext } from "./ShippingDefaultsContext";
import { Truck, X, Search, Check, CheckCircle2, AlertCircle, Clock, Box } from "lucide-react";
import { createShipmentAction, checkRatesAction } from "@/actions/shipments";
import type { CourierRate } from "@/lib/ithink";
import { PARTNER_IDS, PARTNERS, type ShippingPartner } from "@/lib/partners";
import { hasUnshipped, parcelCodAmount, remainingQuantities, type ShippableOrder } from "@/lib/parcels";
import { btnPrimary, btnSecondary } from "./ui";

export const PRESETS = [
  { label: "1 Book", length: "24", width: "18", height: "2.3", weight: "0.700" },
  { label: "2-3 Books", length: "25", width: "18", height: "6", weight: "0.9" },
  { label: "Bulk Bundle", length: "30", width: "22", height: "10", weight: "1.8" },
];

function getCourierBrand(name: string) {
  const n = name.toLowerCase();
  if (n.includes("bluedart") || n.includes("blue dart")) {
    return { code: "BD", accent: "bg-blue-600" };
  }
  if (n.includes("delhivery")) {
    return { code: "DL", accent: "bg-red-600" };
  }
  if (n.includes("shadowfax")) {
    return { code: "SF", accent: "bg-teal-600" };
  }
  if (n.includes("dtdc")) {
    return { code: "DT", accent: "bg-indigo-600" };
  }
  if (n.includes("xpressbees")) {
    return { code: "XB", accent: "bg-amber-600" };
  }
  return { code: name.slice(0, 2).toUpperCase(), accent: "bg-gray-600" };
}

export function CreateShipmentButton({
  order,
  isExpress = false,
}: {
  order: ShippableOrder & {
    id: string;
    shipment_status: string | null;
    payment_method: string | null;
    total_amount: number;
  };
  isExpress?: boolean;
}) {
  const orderId = order.id;
  const shipmentStatus = order.shipment_status;
  const items = order.order_items ?? [];
  const left = remainingQuantities(order);
  // Copies of each book going into this parcel; anything not touched means "all that is left".
  const [picked, setPicked] = useState<Record<string, number>>({});
  const selection: Record<string, number> = {};
  for (const item of items) {
    const count = Math.min(picked[item.id] ?? left[item.id], left[item.id]);
    if (count > 0) selection[item.id] = count;
  }
  const selectedCopies = Object.values(selection).reduce((sum, n) => sum + n, 0);
  const waitingCopies = Object.values(left).reduce((sum, n) => sum + n, 0) - selectedCopies;
  const isPartlySent = Boolean(order.shipments?.length);

  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [ratesPending, startRatesTransition] = useTransition();
  const [message, setMessage] = useState<{ error?: string; success?: string } | null>(null);

  const defaults = useContext(ShippingDefaultsContext);
  const [dims, setDims] = useState({ length: defaults.length, width: defaults.width, height: defaults.height, weight: defaults.weight });
  const [partner, setPartner] = useState<ShippingPartner>(defaults.provider);
  const isCod = order.payment_method === "cod";
  const viaIcc = partner === "icc";
  const [rates, setRates] = useState<CourierRate[] | null>(null);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const lowestRate = useMemo(() => {
    if (!rates || rates.length === 0) return null;
    return Math.min(...rates.map((r) => r.rate));
  }, [rates]);

  // Only meaningful when couriers actually differ in TAT — if every courier reports the same
  // number of days (common for a single pincode/zone), there is no "fastest" to call out.
  const fastestTat = useMemo(() => {
    if (!rates || rates.length === 0) return null;
    const tats = rates
      .map((r) => (r.deliveryTat ? parseFloat(r.deliveryTat) : NaN))
      .filter((n) => !Number.isNaN(n));
    if (tats.length === 0) return null;
    const min = Math.min(...tats);
    const hasVariation = tats.some((t) => t !== min);
    return hasVariation ? min : null;
  }, [rates]);

  const selectedRate = selectedIndex !== null ? rates?.[selectedIndex] ?? null : null;

  // For a customer who paid for Express delivery, default the pick to whichever courier reports
  // the lowest TAT instead of the cheapest one — cheapest-first only makes sense for standard orders.
  const pickBestIndex = (allRates: CourierRate[]): number | null => {
    if (allRates.length === 0) return null;
    if (!isExpress) return 0;
    let best = allRates[0];
    for (const r of allRates) {
      const bestTat = best.deliveryTat ? parseFloat(best.deliveryTat) : Infinity;
      const rTat = r.deliveryTat ? parseFloat(r.deliveryTat) : Infinity;
      if (rTat < bestTat || (rTat === bestTat && r.rate < best.rate)) best = r;
    }
    return allRates.indexOf(best);
  };

  const buildFormData = () => {
    const fd = new FormData();
    fd.set("length", dims.length);
    fd.set("width", dims.width);
    fd.set("height", dims.height);
    fd.set("weight", dims.weight);
    fd.set("partner", partner);
    fd.set("courier", (!viaIcc && selectedRate?.courier.toLowerCase()) || "");
    fd.set("serviceType", (!viaIcc && selectedRate?.serviceType) || "");
    fd.set("items", JSON.stringify(selection));
    return fd;
  };

  const handleCheckRates = () => {
    setRatesError(null);
    setRates(null);
    setSelectedIndex(null);
    startRatesTransition(async () => {
      const result = await checkRatesAction(orderId, buildFormData()).catch(() => ({ error: "Connection problem. Check your internet and try again." }));
      if ("error" in result) {
        setRatesError(result.error);
      } else {
        setRates(result.rates);
        setSelectedIndex(pickBestIndex(result.rates));
      }
    });
  };

  const applyPreset = (preset: (typeof PRESETS)[0]) => {
    setDims({
      length: preset.length,
      width: preset.width,
      height: preset.height,
      weight: preset.weight,
    });
  };

  const handleSubmit = () => {
    setMessage(null);
    startTransition(async () => {
      // A dropped connection must not take the page down, and the courier may already have booked the parcel.
      const result = await createShipmentAction(orderId, buildFormData()).catch(() => ({
        error: "Connection lost. Reload the page and check this order before trying again: the shipment may already be booked.",
      }));
      if ("error" in result) {
        setMessage({ error: result.error });
      } else {
        const rest = result.complete ? "" : " The other books can be sent later.";
        setMessage({
          success: viaIcc
            ? `Sent to Indian Courier. Now book it in their panel; the AWB will show here.${rest}${result.note ? ` ${result.note}` : ""}`
            : `Shipment created — AWB ${result.waybill ?? "assigned"}.${rest}`,
        });
        setPicked({});
        setRates(null);
        setSelectedIndex(null);
        // A note has to be read, so the dialog stays open for it.
        if (!result.note) setTimeout(() => setOpen(false), viaIcc ? 3000 : 1600);
      }
    });
  };

  // Rates depend on what is in the parcel, so a changed choice needs a fresh check.
  const pickCopies = (itemId: string, count: number) => {
    setPicked((current) => ({ ...current, [itemId]: count }));
    setRates(null);
    setSelectedIndex(null);
    setMessage(null);
  };

  // After every hook, so the hook count never changes between renders.
  if (shipmentStatus === "created" || !hasUnshipped(order)) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setMessage(null);
          setRates(null);
          setSelectedIndex(null);
          setPartner(isCod ? "ithink" : defaults.provider);
          setDims({ length: defaults.length, width: defaults.width, height: defaults.height, weight: defaults.weight });
          // Only the default books are ticked, when this order has any of them still to send.
          const wanted = (item: (typeof items)[number]) => defaults.bookIds.includes(item.book_id ?? "");
          const narrow = items.some((item) => wanted(item) && left[item.id] > 0);
          setPicked(narrow ? Object.fromEntries(items.filter((item) => !wanted(item)).map((item) => [item.id, 0])) : {});
        }}
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700"
      >
        <Truck className="h-3.5 w-3.5" />
        <span>{isPartlySent ? "Ship Remaining" : shipmentStatus === "failed" ? "Retry Shipment" : "Create Shipment"}</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-lg bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <div>
                <h3 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
                  Create Shipment
                  {isExpress && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                      Express order
                    </span>
                  )}
                </h3>
                <p className="text-xs text-gray-500">
                  {viaIcc
                    ? `${isExpress ? "Express order. " : ""}Sends the order to Indian Courier; you book the courier in their panel.`
                    : isExpress
                      ? "Customer paid for Express delivery — the fastest courier is pre-selected."
                      : "Compare courier rates and generate an AWB via iThink Logistics."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="rounded-full p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {message?.error && (
                <div className="flex items-center gap-2.5 rounded-md border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{message.error}</span>
                </div>
              )}
              {message?.success && (
                <div className="flex items-center gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{message.success}</span>
                </div>
              )}

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-gray-700">Shipping partner</span>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Shipping partner">
                  {PARTNER_IDS.map((id) => {
                    const blocked = id === "icc" && isCod;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={partner === id}
                        disabled={blocked || pending}
                        onClick={() => {
                          setPartner(id);
                          setMessage(null);
                        }}
                        className={`rounded-md border px-3 py-2 text-left text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                          partner === id ? "border-brand-500 bg-brand-50 text-gray-900" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
                        }`}
                      >
                        {PARTNERS[id].label}
                        <span className="mt-0.5 block text-[11px] font-normal text-gray-500">
                          {blocked ? "Not for Cash on Delivery" : id === defaults.provider ? "Default" : id === "icc" ? "Book in their panel" : "AWB made here"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Which books go in this parcel */}
              <div className="space-y-2 rounded-md border border-gray-200 p-4">
                <span className="block text-xs font-semibold text-gray-700">Books in this parcel</span>
                {items
                  .filter((item) => left[item.id] > 0)
                  .map((item) => {
                    const count = selection[item.id] ?? 0;
                    return (
                      <div key={item.id} className="flex items-center justify-between gap-3">
                        <label className="flex min-w-0 cursor-pointer items-center gap-2 text-xs text-gray-800">
                          <input
                            type="checkbox"
                            checked={count > 0}
                            onChange={(e) => pickCopies(item.id, e.target.checked ? left[item.id] : 0)}
                            className="h-4 w-4 shrink-0 accent-brand-600"
                          />
                          <span className="truncate">{item.product_name}</span>
                        </label>
                        {left[item.id] > 1 ? (
                          <select
                            value={count}
                            onChange={(e) => pickCopies(item.id, Number(e.target.value))}
                            aria-label={`Copies of ${item.product_name}`}
                            className="shrink-0 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs"
                          >
                            {Array.from({ length: left[item.id] + 1 }, (_, n) => (
                              <option key={n} value={n}>
                                {n} of {left[item.id]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="shrink-0 text-xs text-gray-500">1 copy</span>
                        )}
                      </div>
                    );
                  })}
                <p className="border-t border-gray-100 pt-2 text-[11px] text-gray-500">
                  {selectedCopies === 0
                    ? "Choose at least one book."
                    : `Sending ${selectedCopies} cop${selectedCopies === 1 ? "y" : "ies"} now${waitingCopies > 0 ? `, ${waitingCopies} left for later` : ""}. Set the weight and size for this parcel only.`}
                </p>
                {order.payment_method === "cod" && selectedCopies > 0 && (
                  <p className="text-xs font-semibold text-amber-700">
                    Cash to collect with this parcel: ₹{parcelCodAmount(order, Number(order.total_amount), selection)} (order total ₹{order.total_amount})
                  </p>
                )}
              </div>

              {/* Package dimensions */}
              <div className="space-y-3 rounded-md border border-gray-200 bg-gray-50 p-4">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                    <Box className="h-3.5 w-3.5" />
                    Package Dimensions & Weight
                  </span>

                  <div className="flex items-center gap-1.5">
                    <Link href="/admin/settings#shipping-defaults" target="_blank" className="mr-1 self-center text-[11px] font-medium text-brand-600 hover:underline">
                      Change default
                    </Link>
                    {PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className="rounded border border-gray-300 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-600 hover:border-brand-400 hover:text-brand-600"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {/* Length */}
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-gray-600">Length</label>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        step="0.1"
                        value={dims.length}
                        onChange={(e) => setDims((d) => ({ ...d, length: e.target.value }))}
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-gray-400">
                        cm
                      </span>
                    </div>
                  </div>

                  {/* Width */}
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-gray-600">Width</label>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        step="0.1"
                        value={dims.width}
                        onChange={(e) => setDims((d) => ({ ...d, width: e.target.value }))}
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-gray-400">
                        cm
                      </span>
                    </div>
                  </div>

                  {/* Height */}
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-gray-600">Height</label>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        step="0.1"
                        value={dims.height}
                        onChange={(e) => setDims((d) => ({ ...d, height: e.target.value }))}
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-gray-400">
                        cm
                      </span>
                    </div>
                  </div>

                  {/* Weight */}
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-gray-600">Weight</label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0.1"
                        step="0.1"
                        value={dims.weight}
                        onChange={(e) => setDims((d) => ({ ...d, weight: e.target.value }))}
                        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-gray-400">
                        kg
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {viaIcc && (
                <p className="rounded-md border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900">
                  The order reaches your Indian Courier panel as &quot;Not Booked&quot;. Choose the courier and book it there. The AWB then shows here by itself.
                </p>
              )}

              {/* Rate checker */}
              {!viaIcc && (
              <button
                type="button"
                onClick={handleCheckRates}
                disabled={ratesPending || selectedCopies === 0}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-gray-300 bg-gray-50 py-2.5 text-xs font-medium text-gray-700 transition hover:border-brand-400 hover:text-brand-700 disabled:opacity-60"
              >
                <Search className={`h-4 w-4 ${ratesPending ? "animate-spin" : ""}`} />
                {ratesPending ? "Checking rates..." : rates ? "Refresh Rates" : "Check Courier Rates"}
              </button>
              )}

              {!viaIcc && ratesError && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
                  {ratesError}
                </div>
              )}

              {/* Rate list */}
              {!viaIcc && rates && rates.length > 0 && (
                <div className="space-y-2.5">
                  <div>
                    <span className="text-xs font-semibold text-gray-700">
                      Available Couriers ({rates.length})
                    </span>
                    <p className="mt-0.5 text-[11px] text-gray-400">
                      Days = estimated delivery time. Zone = iThink&apos;s distance-based pricing zone for this
                      route — not something you need to change.
                    </p>
                  </div>

                  <div className="space-y-2">
                    {rates.map((r, originalIdx) => {
                      const isSelected = selectedIndex === originalIdx;
                      const isBestValue = r.rate === lowestRate;
                      const isFastest =
                        fastestTat !== null && r.deliveryTat !== null && parseFloat(r.deliveryTat) === fastestTat;
                      const brand = getCourierBrand(r.courier);

                      return (
                        <label
                          key={`${r.courier}-${r.serviceType ?? "default"}`}
                          className={`flex cursor-pointer items-center justify-between rounded-md border p-3 transition select-none ${
                            isSelected
                              ? "border-brand-500 bg-brand-50"
                              : "border-gray-200 bg-white hover:border-gray-300"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="radio"
                              name="courier-pick"
                              checked={isSelected}
                              onChange={() => setSelectedIndex(originalIdx)}
                              className="sr-only"
                            />

                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${brand.accent} text-xs font-semibold text-white`}
                            >
                              {brand.code}
                            </div>

                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-gray-900">{r.courier}</span>
                                {isBestValue && (
                                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
                                    Lowest Rate
                                  </span>
                                )}
                                {isFastest && !isBestValue && (
                                  <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800">
                                    Fastest
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-500">
                                {r.deliveryTat && (
                                  <span className="flex items-center gap-1">
                                    <Clock className="h-3 w-3 text-gray-400" />
                                    ~{r.deliveryTat} days
                                  </span>
                                )}
                                {r.zone && (
                                  <span
                                    className="cursor-help"
                                    title="Shipping zone iThink uses to price this route — set by the courier network, not something you need to act on."
                                  >
                                    · Zone {r.zone}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 text-right">
                            <div>
                              <span className="text-sm font-semibold text-gray-900">
                                ₹{r.rate.toFixed(0)}
                              </span>
                              <span className="block text-[10px] text-gray-400">Incl. GST</span>
                            </div>

                            <div
                              className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                                isSelected
                                  ? "border-brand-600 bg-brand-600 text-white"
                                  : "border-gray-300 bg-white text-transparent"
                              }`}
                            >
                              <Check className="h-3 w-3" />
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {!viaIcc && rates && rates.length === 0 && !ratesError && (
                <div className="rounded-md border border-gray-200 bg-gray-50 p-4 text-center text-xs text-gray-500">
                  No couriers currently service this pincode for this weight and payment method.
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-4 border-t border-gray-100 bg-gray-50 px-6 py-4">
              <div className="text-xs">
                {viaIcc ? (
                  <span className="text-xs font-semibold text-gray-900">Indian Courier Company</span>
                ) : selectedRate ? (
                  <div>
                    <span className="block text-[10px] uppercase text-gray-400">Selected</span>
                    <span className="font-semibold text-gray-900">
                      {selectedRate.courier} · ₹{selectedRate.rate.toFixed(0)}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-gray-400">Select a courier to continue</span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className={btnSecondary}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={pending || selectedCopies === 0}
                  className={btnPrimary}
                >
                  <Truck className="mr-2 h-4 w-4" />
                  {pending
                    ? viaIcc ? "Sending..." : "Generating AWB..."
                    : viaIcc
                      ? "Send to Indian Courier"
                      : selectedRate
                      ? `Dispatch via ${selectedRate.courier}`
                      : "Create Shipment"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
