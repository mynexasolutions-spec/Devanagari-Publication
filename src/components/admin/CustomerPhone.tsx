"use client";

import { useState, useTransition } from "react";
import { Pencil, Phone } from "lucide-react";
import { adminUpdateOrderPhone } from "@/actions/orders";
import { CopyButton } from "./OrderExtras";

/** The customer's number on an order, correctable by the admin until a shipment has been created. */
export function CustomerPhone({
  orderId,
  phone,
  editable,
  onSaved,
}: {
  orderId: string;
  phone: string | null;
  editable: boolean;
  onSaved: (phone: string) => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (value === null) return;
    setError(null);
    startSaving(async () => {
      try {
        const result = await adminUpdateOrderPhone(orderId, value);
        if ("error" in result) {
          setError(result.error);
          return;
        }
        onSaved(result.phone);
        setValue(null);
      } catch {
        setError("Could not save the number. Please check your connection and try again.");
      }
    });
  };

  if (value === null) {
    return (
      <div className="flex items-center gap-2.5 px-3 py-1.5">
        <Phone className="h-3.5 w-3.5 shrink-0 text-gray-500" />
        <span className="min-w-0 flex-1 text-sm font-semibold tabular-nums tracking-wide text-gray-900">{phone ?? "—"}</span>
        {editable && (
          <button
            type="button"
            title="Edit number"
            aria-label="Edit number"
            onClick={() => {
              setError(null);
              setValue(phone ?? "");
            }}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-gray-600 hover:bg-white hover:text-brand-700 hover:shadow-sm"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
        {phone && <CopyButton iconOnly text={phone} label="Copy number" />}
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-1.5 px-3 py-2 text-xs">
      <div className="flex items-center gap-2.5">
        <Phone className="h-3.5 w-3.5 shrink-0 text-gray-500" />
        <input
          type="tel"
          aria-label="Mobile number"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || isSaving) return;
            e.stopPropagation();
            setValue(null);
          }}
          required
          maxLength={16}
          autoFocus
          className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm font-semibold tabular-nums text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
        <button type="submit" disabled={isSaving} className="cursor-pointer rounded-md bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
          {isSaving ? "Saving..." : "Save"}
        </button>
        <button type="button" onClick={() => setValue(null)} disabled={isSaving} className="cursor-pointer rounded-md px-2 py-1.5 font-medium text-gray-700 hover:bg-white disabled:opacity-60">
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="font-semibold text-red-600">
          {error}
        </p>
      )}
    </form>
  );
}
