"use client";

import { createContext } from "react";
import { BUILT_IN_SHIPPING_DEFAULTS } from "@/lib/shipping-defaults";

export const ShippingDefaultsContext = createContext(BUILT_IN_SHIPPING_DEFAULTS);
