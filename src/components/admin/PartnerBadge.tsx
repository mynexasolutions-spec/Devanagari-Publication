import { PARTNERS, type ShippingPartner } from "@/lib/partners";

export function PartnerBadge({ partner }: { partner: ShippingPartner }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${PARTNERS[partner].badge}`}>
      {PARTNERS[partner].short}
    </span>
  );
}
