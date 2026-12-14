// What a new shipment is filled in with. No server-only imports: the admin dialogs use this too.
import { isPartner, type ShippingPartner } from "./partners";

export type ShippingDefaults = {
  length: string;
  width: string;
  height: string;
  weight: string;
  /** The shipping partner selected when a shipment is created. */
  provider: ShippingPartner;
  /** Books ticked in a new parcel. Empty means every book that is still to be sent. */
  bookIds: string[];
};

export const BUILT_IN_SHIPPING_DEFAULTS: ShippingDefaults = { length: "24", width: "18", height: "2.3", weight: "0.700", provider: "ithink", bookIds: [] };

/** Up to three digits and three decimals, above zero: centimetres or kilograms (to the gram). */
export const isParcelNumber = (value: string) => /^\d{1,3}(\.\d{1,3})?$/.test(value) && Number(value) > 0;

/** Reads what was saved, falling back to the built-in value for anything missing or invalid. */
export function parseShippingDefaults(raw: unknown): ShippingDefaults {
  const saved = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const size = (key: "length" | "width" | "height" | "weight") => {
    const value = String(saved[key] ?? "").trim();
    return isParcelNumber(value) ? value : BUILT_IN_SHIPPING_DEFAULTS[key];
  };
  const bookIds = Array.isArray(saved.bookIds) ? saved.bookIds.filter((id): id is string => typeof id === "string") : [];
  const provider = isPartner(saved.provider) ? saved.provider : BUILT_IN_SHIPPING_DEFAULTS.provider;
  return { length: size("length"), width: size("width"), height: size("height"), weight: size("weight"), provider, bookIds };
}
