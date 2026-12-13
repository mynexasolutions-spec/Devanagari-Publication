"use client";

import { startTransition, useActionState } from "react";
import { Loader2 } from "lucide-react";
import { saveShippingDefaults, type SaveDefaultsState } from "@/actions/shipping-defaults";
import type { ShippingDefaults } from "@/lib/shipping-defaults";
import { btnPrimary, card, inputCls, labelCls } from "./ui";

export function ShippingDefaultsForm({ defaults, books }: { defaults: ShippingDefaults; books: { id: string; title: string }[] }) {
  const [state, save, pending] = useActionState(
    (prev: SaveDefaultsState, data: FormData) => saveShippingDefaults(prev, data).catch((): SaveDefaultsState => ({ error: "Connection problem. Please try again." })),
    {},
  );
  const size = (key: "length" | "width" | "height" | "weight", label: string) => (
    <label className={labelCls}>
      {label}
      <input name={key} defaultValue={defaults[key]} inputMode="decimal" required className={inputCls + " mt-1"} />
    </label>
  );

  return (
    <form
      id="shipping-defaults"
      // Not the `action` prop: that empties the fields again after a failed save.
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => save(data));
      }}
      className={card + " scroll-mt-24 p-6"}
    >
      <h2 className="mb-1 text-lg font-semibold text-gray-900">Shipping defaults</h2>
      <p className="mb-4 text-xs text-gray-600">Filled in automatically when you create a shipment. You can still change them for any single parcel.</p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {size("length", "Length (cm)")}
        {size("width", "Width (cm)")}
        {size("height", "Height (cm)")}
        {size("weight", "Weight (kg)")}
      </div>

      <fieldset className="mt-5">
        <legend className={labelCls}>Books ticked by default in a parcel</legend>
        <p className="mb-2 mt-0.5 text-xs text-gray-600">
          Tick none to include every book. If an order has none of the ticked books, all its books are selected. &quot;Ship Selected&quot; always sends every book.
        </p>
        <div className="space-y-2">
          {books.map((book) => (
            <label key={book.id} className="flex cursor-pointer items-center gap-2 text-sm text-gray-800">
              <input type="checkbox" name="book" value={book.id} defaultChecked={defaults.bookIds.includes(book.id)} className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
              {book.title}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={btnPrimary}>
          {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {pending ? "Saving..." : "Save shipping defaults"}
        </button>
        {!pending && (state.error || state.success) && (
          <p role="status" className={`text-sm font-medium ${state.error ? "text-red-700" : "text-emerald-700"}`}>
            {state.error ?? state.success}
          </p>
        )}
      </div>
    </form>
  );
}
