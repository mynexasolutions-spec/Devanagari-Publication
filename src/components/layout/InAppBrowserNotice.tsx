"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { useCartWishlist } from "@/components/providers/CartWishlistProvider";

const subscribe = () => () => {};

/**
 * Instagram and Facebook open links in their own built-in browser, where UPI apps such as Google Pay and
 * PhonePe cannot be launched ("This app is currently not available" on the payment page). Shown only there.
 */
export default function InAppBrowserNotice({ className = "" }: { className?: string }) {
  const userAgent = useSyncExternalStore(subscribe, () => navigator.userAgent, () => "");
  const pathname = usePathname();
  const { cart } = useCartWishlist();
  const [copied, setCopied] = useState(false);

  if (!/Instagram|FBAN|FBAV|FB_IAB/i.test(userAgent)) return null;

  // The cart stays behind in this browser, so from the cart or checkout the book's own page is opened instead.
  const path = (pathname === "/cart" || pathname === "/checkout") && cart.length ? `/product/${cart[0].id}` : pathname;
  const url = window.location.origin + path;
  const isAndroid = /Android/i.test(userAgent);
  const chromeUrl = `intent://${window.location.host}${path}#Intent;scheme=${window.location.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;

  return (
    <div role="note" className={`bg-amber-50 px-4 py-3 text-center text-sm text-amber-950 print:hidden ${className}`}>
      <p className="font-semibold">Google Pay / PhonePe will not work inside Instagram or Facebook.</p>
      <p className="mt-0.5 text-xs">
        {isAndroid ? "Open this site in Chrome to pay." : "Tap ••• at the top and choose “Open in external browser”, or copy the link into Safari."}
        {cart.length > 0 && " Add the book to the cart again there."}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {isAndroid && (
          <a href={chromeUrl} className="inline-flex items-center gap-1.5 rounded-lg bg-[#C61821] px-4 py-2 text-xs font-bold text-white">
            <ExternalLink className="h-3.5 w-3.5" /> Open in Chrome
          </a>
        )}
        <button
          type="button"
          onClick={() =>
            navigator.clipboard
              .writeText(url)
              .then(() => setCopied(true))
              // Some built-in browsers block the clipboard; the link is then shown to copy by hand.
              .catch(() => window.prompt("Copy this link and open it in your browser", url))
          }
          className="cursor-pointer rounded-lg border border-amber-300 bg-white px-4 py-2 text-xs font-bold text-amber-950"
        >
          {copied ? "Link copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
