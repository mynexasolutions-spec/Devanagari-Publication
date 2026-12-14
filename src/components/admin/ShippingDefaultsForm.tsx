"use client";

import { startTransition, useActionState } from "react";
import { Loader2, Package } from "lucide-react";
import { saveShippingDefaults, type SaveDefaultsState } from "@/actions/shipping-defaults";
import type { ShippingDefaults } from "@/lib/shipping-defaults";
import { PARTNER_IDS, PARTNERS } from "@/lib/partners";
import { btnPrimary } from "./ui";
import { Field, GroupTitle, SettingsSection } from "./SettingsUI";

export function ShippingDefaultsForm({
  defaults,
  books,
  iccReady,
}: {
  defaults: ShippingDefaults;
  books: { id: string; title: string }[];
  iccReady: boolean;
}) {
  const [state, save, pending] = useActionState(
    (prev: SaveDefaultsState, data: FormData) => saveShippingDefaults(prev, data).catch((): SaveDefaultsState => ({ error: "Connection problem. Please try again." })),
    {},
  );
  const size = (key: "length" | "width" | "height" | "weight", label: string, unit: string) => (
    <Field label={label} name={key} defaultValue={defaults[key]} inputMode="decimal" required trail={unit} />
  );
  const ABOUT = {
    ithink: "Books the courier and gives the AWB at once.",
    icc: "Order goes to their panel; book the courier there. No Cash on Delivery.",
  };

  return (
    <form
      id="shipping-defaults"
      // Not the `action` prop: that empties the fields again after a failed save.
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => save(data));
      }}
      className="scroll-mt-24"
    >
      <SettingsSection icon={Package} title="Parcel defaults" description="Filled in when you create a shipment. You can still change them for any single parcel.">
        <fieldset>
          <legend className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">Default shipping partner</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {PARTNER_IDS.map((id) => (
              <label key={id} className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 px-4 py-3 transition hover:border-gray-300 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
                <input type="radio" name="provider" value={id} defaultChecked={defaults.provider === id} className="mt-0.5 h-4 w-4 accent-brand-600" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-gray-900">{PARTNERS[id].label}</span>
                  <span className="mt-0.5 block text-xs text-gray-500">{ABOUT[id]}</span>
                </span>
              </label>
            ))}
          </div>
          {!iccReady && (
            <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-xs text-amber-800 ring-1 ring-amber-200">
              Indian Courier Company is not set up yet: the server needs ICC_EMAIL, ICC_PASSWORD and ICC_PICKUP_ADDRESS_ID.
            </p>
          )}
        </fieldset>

        <div className="border-t border-gray-100 pt-5">
          <GroupTitle>Parcel size and weight</GroupTitle>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {size("length", "Length", "cm")}
            {size("width", "Width", "cm")}
            {size("height", "Height", "cm")}
            {size("weight", "Weight", "kg")}
          </div>
        </div>

        <fieldset className="border-t border-gray-100 pt-5">
          <legend className="float-left mb-1 w-full text-xs font-semibold uppercase tracking-wider text-gray-500">Books ticked by default in a parcel</legend>
          <p className="clear-both mb-3 text-xs text-gray-500">
            Tick none to include every book. If an order has none of the ticked books, all its books are selected. &quot;Ship Selected&quot; always sends every book.
          </p>
          <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
            {books.map((book) => (
              <label key={book.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 transition hover:border-gray-300 has-[:checked]:border-brand-200 has-[:checked]:bg-brand-50/50">
                <input type="checkbox" name="book" value={book.id} defaultChecked={defaults.bookIds.includes(book.id)} className="h-4 w-4 shrink-0 accent-brand-600" />
                {book.title}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-gray-100 pt-4">
          {!pending && (state.error || state.success) && (
            <p role="status" className={`mr-auto text-sm font-medium ${state.error ? "text-red-700" : "text-emerald-700"}`}>
              {state.error ?? state.success}
            </p>
          )}
          <button type="submit" disabled={pending} className={btnPrimary}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {pending ? "Saving..." : "Save parcel defaults"}
          </button>
        </div>
      </SettingsSection>
    </form>
  );
}
