"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { checkIccOrder, removeIccParcel, type IccActionResult } from "@/actions/icc";
import type { Parcel } from "@/lib/parcels";

const PANEL_URL = "https://app.indiancouriercompany.com/";
const small = "inline-flex cursor-pointer items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50";

/** What the admin can do with an Indian Courier parcel that has not been picked up. */
export function IccPendingActions({ parcel }: { parcel: Parcel }) {
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [note, setNote] = useState<IccActionResult | null>(null);
  const [copied, setCopied] = useState(false);
  const pending = !parcel.awb_number;
  // Four buttons before booking: two to a row, evenly sized.
  const action = pending ? `${small} flex-1 basis-[40%] justify-center whitespace-nowrap` : small;

  const run = (action: () => Promise<IccActionResult>) => {
    setNote(null);
    startBusy(async () => {
      setNote(await action().catch(() => ({ ok: false, message: "Connection problem. Please try again." })));
      router.refresh();
    });
  };

  return (
    <div className="space-y-1.5">
      {pending && (
        <p className="text-xs font-semibold text-orange-800">
          Not booked yet. Book <span className="font-mono">{parcel.provider_ref}</span> in the Indian Courier panel.
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {pending && (
          <>
            <a href={PANEL_URL} target="_blank" rel="noreferrer" className={action}>
              <ExternalLink className="h-3 w-3" /> Open panel
            </a>
            <button
              type="button"
              className={action}
              onClick={() =>
                navigator.clipboard.writeText(parcel.provider_ref ?? "").then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                })
              }
            >
              <Copy className="h-3 w-3" /> {copied ? "Copied" : "Copy order no."}
            </button>
            <button type="button" className={action} disabled={busy} onClick={() => run(() => checkIccOrder(parcel.order_id))}>
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Check for AWB
            </button>
          </>
        )}
        <button
          type="button"
          className={action + " text-red-700"}
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Remove this parcel so the books can be sent again?\n\nDelete or cancel ${parcel.provider_ref} in the Indian Courier panel first, or it may go out twice.`)) {
              run(() => removeIccParcel(parcel.id));
            }
          }}
        >
          <Trash2 className="h-3 w-3" /> Remove
        </button>
      </div>
      {note && <p className={`text-[11px] ${note.ok ? "text-gray-700" : "text-red-600"}`}>{note.message}</p>}
    </div>
  );
}
