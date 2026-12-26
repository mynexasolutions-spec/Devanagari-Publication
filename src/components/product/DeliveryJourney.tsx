"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Home, Package, Truck } from "lucide-react";
import styles from "./DeliveryJourney.module.css";

interface DeliveryJourneyProps {
  /** Free text from Admin -> Settings, e.g. "3-5 days". */
  deliveryDays: string;
  /** Formatted ship date of a pre-order book; leave empty for books in stock. */
  shipsFrom?: string;
}

/** Delivery truck in the brand colours: name on the side, logo mark on the door. */
function BrandTruck() {
  return (
    <svg viewBox="0 0 132 66" fill="none" className="relative block w-full overflow-visible">
      <defs>
        <linearGradient id="dj-cargo" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E3323B" />
          <stop offset="1" stopColor="#B5131B" />
        </linearGradient>
        <linearGradient id="dj-cab" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#EDE7E4" />
        </linearGradient>
        <linearGradient id="dj-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5B7C95" />
          <stop offset="1" stopColor="#22333F" />
        </linearGradient>
        <linearGradient id="dj-beam" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFD84D" stopOpacity="0.6" />
          <stop offset="1" stopColor="#FFD84D" stopOpacity="0" />
        </linearGradient>
      </defs>

      <ellipse cx="66" cy="65" rx="62" ry="2.6" fill="#1D2129" opacity="0.16" />

      {/* Only visible while driving */}
      <g className={styles.speed}>
        <path d="M127 43L158 37V59L127 47Z" fill="url(#dj-beam)" />
        <g stroke="#C61821" strokeWidth="2" strokeLinecap="round">
          <path d="M-20 14H-5" opacity="0.45" />
          <path d="M-30 26H-5" opacity="0.25" />
          <path d="M-16 38H-5" opacity="0.45" />
        </g>
        <circle className={styles.puff} cx="-5" cy="55" r="4" fill="#A8A29E" />
        <circle className={`${styles.puff} ${styles.puffLate}`} cx="-5" cy="55" r="4" fill="#A8A29E" />
      </g>

      <g className={styles.body}>
        {/* Chassis */}
        <rect x="4" y="48" width="120" height="6" rx="2" fill="#2B2F36" />

        {/* Cargo box */}
        <rect x="1" y="3" width="87" height="47" rx="4" fill="url(#dj-cargo)" />
        <rect x="1" y="3" width="87" height="4.5" rx="2.2" fill="#FFFFFF" opacity="0.22" />
        <rect x="4.5" y="10" width="80" height="33" rx="2.5" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="0.9" />
        <text x="44.5" y="28.5" textAnchor="middle" fill="#FFFFFF" fontSize="20" fontWeight="800" className="font-devanagari">
          देवनागरी
        </text>
        <text x="45" y="38.8" textAnchor="middle" fill="#FFE0E2" fontSize="6.4" fontWeight="700" letterSpacing="1.5" className="font-sans">
          PUBLICATIONS
        </text>
        <rect x="1" y="45.5" width="87" height="2" fill="#FFD84D" />

        {/* Cab */}
        <path d="M90 13H109C111.4 13 113.6 14.2 114.9 16.2L122 28L126 30.4C127.3 31.2 128 32.5 128 34V48C128 49.7 126.7 51 125 51H90V13Z" fill="url(#dj-cab)" stroke="#D6CFCB" strokeWidth="0.8" />
        <path d="M99 17.5H108.4C109.8 17.5 111 18.2 111.7 19.4L116.6 28.5H99V17.5Z" fill="url(#dj-glass)" />
        <path d="M102.5 17.5H105.5L101 28.5H99V26Z" fill="#FFFFFF" opacity="0.28" />
        <path d="M96.5 15.5V49" stroke="#D6CFCB" strokeWidth="0.9" />
        <rect x="100" y="31.5" width="12.5" height="12.5" rx="2.5" fill="#C61821" />
        <text x="106.2" y="41.6" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="800" className="font-devanagari">
          दे
        </text>
        <rect x="90" y="45.5" width="38" height="2" fill="#C61821" />
        <rect x="123.5" y="35.5" width="4.5" height="6" rx="1.6" fill="#FFD84D" stroke="#E0A800" strokeWidth="0.5" />
        <rect x="121" y="49" width="9.5" height="4" rx="1.6" fill="#2B2F36" />
        <rect x="0" y="39.5" width="2.6" height="5" rx="1" fill="#FF8A8F" />
      </g>

      {[20, 39, 108].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="55" r="10.6" fill="#2B2F36" />
          <g className={styles.wheel}>
            <circle cx={cx} cy="55.5" r="9" fill="#16181D" />
            <circle cx={cx} cy="55.5" r="5.2" fill="#E7E5E4" />
            <path d={`M${cx - 5.2} 55.5H${cx + 5.2}M${cx} 50.3V60.7`} stroke="#78716C" strokeWidth="1.5" />
            <circle cx={cx} cy="55.5" r="1.7" fill="#C61821" />
          </g>
        </g>
      ))}
    </svg>
  );
}

/** Pale town skyline that repeats, so it is never stretched on wide screens. */
function Skyline() {
  return (
    <svg className="absolute inset-x-0 bottom-full h-[84px] w-full [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
      <defs>
        <pattern id="dj-town" width="420" height="84" patternUnits="userSpaceOnUse">
          <path d="M0 84V66Q55 38 115 62T235 56T345 60T420 66V84Z" fill="#FBEFEF" />
          <g fill="#F5E3E3">
            <path d="M38 84V44H66V84ZM70 84V56H92V84ZM182 84V50H204V84ZM208 84V36H232V84ZM236 84V58H256V84Z" />
            {/* Temple */}
            <path d="M310 84V62H314Q316 40 325 30Q334 40 336 62H340V84ZM324 22H326V32H324Z" />
          </g>
          <g fill="#FFFFFF">
            <path d="M44 51h5v5h-5zM55 51h5v5h-5zM44 62h5v5h-5zM55 62h5v5h-5zM213 43h5v5h-5zM222 43h5v5h-5zM213 54h5v5h-5zM222 54h5v5h-5zM188 58h4v5h-4zM195 58h4v5h-4z" />
          </g>
          <g fill="#D8E8DA">
            <circle cx="128" cy="62" r="11" />
            <circle cx="148" cy="67" r="8" />
            <circle cx="282" cy="64" r="10" />
            <circle cx="376" cy="61" r="12" />
            <circle cx="396" cy="68" r="8" />
          </g>
          <path d="M128 64V84M148 69V84M282 66V84M376 63V84M396 70V84" stroke="#CDBFB4" strokeWidth="2" />
        </pattern>
      </defs>
      <rect width="100%" height="84" fill="url(#dj-town)" />
    </svg>
  );
}

function Cloud({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 60 24" className={`${styles.cloud} absolute ${className}`}>
      <path d="M12 23a8 8 0 0 1-1-16 13 13 0 0 1 24-2 10 10 0 0 1 14 8 5.5 5.5 0 0 1 0 10Z" fill="#F1F0EF" />
    </svg>
  );
}

/** Looping "how your book reaches you" animation for the product page. */
export default function DeliveryJourney({ deliveryDays, shipsFrom }: DeliveryJourneyProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  // Starts when scrolled into view and pauses off screen, so it never runs unseen.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const observer = new IntersectionObserver(([entry]) => setIsVisible(entry.isIntersecting), { threshold: 0.3 });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  const steps = [
    { label: "Ordered", detail: "Confirmed right away", icon: Check, className: styles.stop1 },
    { label: "Dispatched", detail: shipsFrom ? `Ships from ${shipsFrom}` : "Packed with care", icon: Package, className: styles.stop2 },
    { label: "On the Way", detail: "Track in My Account", icon: Truck, className: styles.stop3 },
    { label: "Delivered", detail: shipsFrom ? "At your doorstep" : `Estimated ${deliveryDays}`, icon: Home, className: styles.stop4 },
  ];

  return (
    <section
      ref={sectionRef}
      aria-labelledby="delivery-journey-title"
      className={`mt-10 sm:mt-12 overflow-hidden rounded-[8px] border border-stone-200/90 bg-gradient-to-b from-white to-[#FFFAFA] py-5 sm:py-6 shadow-sm ${isVisible ? styles.running : ""}`}
    >
      <div className="px-4 sm:px-6">
        <h2 id="delivery-journey-title" className="text-xl sm:text-2xl font-bold font-serif text-stone-900 leading-snug">
          आपकी किताब <span className="text-[#C61821]">आप तक कैसे पहुँचेगी?</span>
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-stone-500">
          {shipsFrom
            ? `अभी Pre-order कीजिए, ${shipsFrom} से Dispatch शुरू होगा`
            : "आज Order कीजिए, हम पैक करके सीधे आपके घर भेजेंगे"}
        </p>
      </div>

      {/* Stops are the centres of 4 equal columns, so the road's first and last stop sit 12.5% in. */}
      <div aria-hidden="true" className="relative mt-[104px] sm:mt-[112px] h-3.5 bg-stone-200">
        <Cloud className="left-[30%] bottom-[92px] w-12 sm:w-16" />
        <Cloud className="right-[14%] bottom-[84px] w-9 sm:w-12" />
        <Skyline />

        {/* Travelled part of the road */}
        <div className="absolute inset-y-0 left-0 w-[12.5%] bg-[#A81119]" />
        <div className="absolute inset-y-0 inset-x-[12.5%]">
          <div className={`${styles.fill} h-full bg-gradient-to-r from-[#A81119] to-[#E52A32]`} />
        </div>
        <div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-[repeating-linear-gradient(90deg,#fff_0_14px,transparent_14px_26px)]" />

        {/* On phones the truck is wider than the end columns, so its trip starts a little further in. */}
        <div className={`${styles.truck} pointer-events-none absolute inset-y-0 inset-x-[max(12.5%,56px)] sm:inset-x-[max(12.5%,86px)] z-10`}>
          <div className="absolute bottom-1 left-0 w-[104px] sm:w-[160px] -translate-x-1/2">
            <svg viewBox="0 0 28 22" className={`${styles.book} absolute left-[34%] -ml-3 sm:-ml-4 -top-1 w-6 sm:w-8`}>
              <rect x="1" y="1" width="26" height="20" rx="2" fill="#991016" />
              <rect x="4" y="1" width="23" height="17" rx="1.5" fill="#FFF7ED" />
              <rect x="4" y="1" width="22" height="15" rx="1.5" fill="#E52A32" />
              <path d="M9 6H21M9 10H17" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <BrandTruck />
          </div>
        </div>

        {/* Lands on the last stop */}
        <svg viewBox="0 0 24 24" className={`${styles.parcel} absolute left-[87.5%] top-0 z-20 -ml-3 h-6 w-6`}>
          <rect x="2" y="4" width="20" height="17" rx="2" fill="#D9A066" />
          <rect x="2" y="4" width="20" height="4" rx="2" fill="#C68E54" />
          <rect x="9.5" y="4" width="5" height="17" fill="#C61821" />
        </svg>
      </div>

      <ol className="mt-3.5 grid grid-cols-4">
        {steps.map(({ label, detail, icon: Icon, className }) => (
          <li key={label} className={`${className} flex flex-col items-center px-0.5 sm:px-2 text-center`}>
            <span aria-hidden="true" className="relative mb-2 h-10 w-10 sm:h-11 sm:w-11">
              <span className={`${styles.ring} absolute inset-0 rounded-full bg-[#C61821]`} />
              <span className="absolute inset-0 flex items-center justify-center rounded-full border-2 border-stone-200 bg-white text-stone-300">
                <Icon size={18} />
              </span>
              <span className={`${styles.lit} absolute inset-0 flex items-center justify-center rounded-full bg-[#C61821] text-white`}>
                <Icon size={18} />
              </span>
            </span>
            <span className="text-[11px] sm:text-sm font-bold leading-tight text-stone-900">{label}</span>
            <span className="mt-0.5 text-[10px] sm:text-xs leading-snug text-stone-500">{detail}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
