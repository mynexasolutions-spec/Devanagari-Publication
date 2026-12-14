"use client";

import { useState, useTransition } from "react";
import { Edit3 } from "lucide-react";
import { adminUpdateOrderPhone } from "@/actions/orders";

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
      <p className="flex items-center gap-2 text-xs text-gray-800">
        {phone ?? "—"}
        {editable && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setValue(phone ?? "");
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-0.5 font-medium text-gray-700 hover:bg-gray-50"
          >
            <Edit3 className="h-3 w-3" /> Edit
          </button>
        )}
      </p>
    );
  }

  return (
    <form onSubmit={save} className="mt-1 space-y-1 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="tel"
          aria-label="Mobile number"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          required
          maxLength={16}
          autoFocus
          className="w-36 rounded-md border border-gray-200 px-2 py-1 text-gray-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
        <button type="submit" disabled={isSaving} className="cursor-pointer rounded-md bg-brand-600 px-2.5 py-1 font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
          {isSaving ? "Saving..." : "Save"}
        </button>
        <button type="button" onClick={() => setValue(null)} disabled={isSaving} className="cursor-pointer rounded-md border border-gray-200 px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">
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
