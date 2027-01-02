"use client";

import { sized } from "@/lib/imagekit";
import { useState, useMemo, useEffect, useRef, useTransition } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  Clock,
  Truck,
  CheckCircle2,
  AlertCircle,
  Search,
  Download,
  ExternalLink,
  Eye,
  Copy,
  Check,
  Phone,
  MapPin,
  CreditCard,
  Calendar,
  ArrowUpDown,
  Zap,
  BookOpen,
  X,
  IndianRupee,
  ArrowUpRight,
  ArrowDownRight,
  SlidersHorizontal,
  PackageSearch,
  User,
  Mail,
  Home,
  Package,
} from "lucide-react";
import { updateOrderStatus, deleteOrder } from "@/actions/orders";
import { paymentBucket } from "@/lib/order-payment";
import { downloadCsv } from "@/lib/csv";
import { BookWiseOrders, bookKey } from "./BookWiseOrders";
import { FilteredStats } from "./FilteredStats";
import { VerifyPaymentsButton } from "./VerifyPaymentsButton";
import { RefundControls } from "./RefundControls";
import { BulkShipButton } from "./BulkShipButton";
import { CancelledShipmentsButton } from "./CancelledShipmentsButton";
import { SyncIthinkButton } from "./SyncIthinkButton";
import { IthinkLiveStatus } from "./IthinkLiveStatus";
import { BookRefunds } from "./BookRefunds";
import { BulkRefundButton } from "./BulkRefundButton";
import { BookCancels } from "./BookCancels";
import { BookStatus } from "./BookStatus";
import { refundedTotal } from "@/lib/part-refunds";
import { getPaymentReason } from "@/actions/payments";
import { WhatsAppIcon } from "@/components/icons/WhatsAppIcon";
import { CreateShipmentButton } from "./CreateShipmentButton";
import { ParcelList } from "./ParcelList";
import { CustomerPhone } from "./CustomerPhone";
import { CopyButton, CustomerHistory, UnpaidActions, customerOrders, isUnpaidOnline } from "./OrderExtras";
import DeliveryAddressCard from "@/components/account/DeliveryAddressCard";
import { adminUpdateOrderAddress, type DeliveryAddress } from "@/actions/orders";
import { codReduction, hasUnshipped, orderAwbs, remainingQuantities, type Cancellation, type Parcel, type PartRefund } from "@/lib/parcels";
import { PreorderHold } from "./PreorderHold";
import { PartnerStats, orderPartners, type PartnerFilter } from "./PartnerStats";
import { PartnerBadge } from "./PartnerBadge";
import { IccBulkCsvButton } from "./IccBulkCsvButton";
import { PARTNERS, awaitingBooking, partnerOf } from "@/lib/partners";
import { TrackShipmentButton } from "./TrackShipmentButton";
import { DeleteButton } from "./DeleteButton";
import { btnSecondary, card, pageTitle } from "./ui";

export type OrderItem = {
  id: string;
  book_id: string | null;
  product_name: string;
  product_sku: string | null;
  quantity: number;
  unit_price: number;
  books: { image_url: string | null } | null;
};

export type Order = {
  id: string;
  order_number: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  total_amount: number;
  order_status: string;
  payment_status: string;
  payment_gateway: string | null;
  payment_method: string | null;
  gateway_order_id: string | null;
  payment_id: string | null;
  refund_status?: string | null;
  shipping_address: string | null;
  landmark: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  shipment_status: string | null;
  shipment_id: string | null;
  awb_number: string | null;
  shipment_error: string | null;
  shipping_method: string | null;
  subtotal_amount: number | null;
  discount_amount: number | null;
  coupon_code: string | null;
  shipping_charge: number | null;
  cod_fee: number | null;
  is_preorder?: boolean | null;
  expected_ship_date?: string | null;
  created_at: string;
  confirmed_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  order_items: OrderItem[];
  shipments?: Parcel[];
  part_refunds?: PartRefund[];
  cancellations?: Cancellation[];
};

const STATUS_CONFIG: Record<
  string,
  { label: string; bg: string; text: string; dot: string; border: string }
> = {
  pending: {
    label: "Pending",
    bg: "bg-amber-50",
    text: "text-amber-700",
    dot: "bg-amber-500",
    border: "border-amber-200",
  },
  confirmed: {
    label: "Confirmed",
    bg: "bg-blue-50",
    text: "text-blue-700",
    dot: "bg-blue-500",
    border: "border-blue-200",
  },
  shipped: {
    label: "Shipped",
    bg: "bg-indigo-50",
    text: "text-indigo-700",
    dot: "bg-indigo-500",
    border: "border-indigo-200",
  },
  delivered: {
    label: "Delivered",
    bg: "bg-emerald-50",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
    border: "border-emerald-200",
  },
  cancelled: {
    label: "Cancelled",
    bg: "bg-rose-50",
    text: "text-rose-700",
    dot: "bg-rose-500",
    border: "border-rose-200",
  },
  payment_failed: {
    label: "Payment Failed",
    bg: "bg-red-50",
    text: "text-red-700",
    dot: "bg-red-500",
    border: "border-red-200",
  },
};

function needsPriorityDispatch(order: Order): boolean {
  return (
    order.shipping_method === "express" &&
    hasUnshipped(order) &&
    order.order_status !== "cancelled" &&
    order.order_status !== "delivered"
  );
}

const STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "shipped", label: "Shipped" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
  { value: "payment_failed", label: "Payment Failed" },
];

// 0 = all orders on one page (can be slow with thousands of rows).
const PAGE_SIZES = [25, 50, 100, 200, 500, 0];

type DateFilter = "all" | "today" | "7d" | "30d" | "month" | "custom";

const DATE_LABELS: Record<DateFilter, string> = {
  all: "All Time",
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  custom: "Custom range",
};

const PAYMENT_LABELS: Record<string, string> = {
  all: "All Payments",
  paid: "Paid Only",
  cod: "COD Orders",
  pending: "Unpaid (Pending)",
  failed: "Failed / Cancelled",
};

// Shipping: "unshipped" is what the Create Shipment / Ship Selected buttons act on (books still to send).
type ShipFilter = "all" | "unshipped" | "shipped" | "failed";

const SHIP_LABELS: Record<ShipFilter, string> = {
  all: "All Shipping",
  unshipped: "Not Shipped",
  shipped: "Already Shipped",
  failed: "Shipment Failed",
};

// Delivery city: Indore orders are often sent by hand or by local delivery, everything else goes by courier.
type CityFilter = "all" | "indore" | "other";

const CITY_LABELS: Record<CityFilter, string> = {
  all: "All Cities",
  indore: "Indore",
  other: "Other Cities",
};

const isIndore = (order: { city: string | null }) => (order.city ?? "").toLowerCase().includes("indore");

type DateRange = { from: string; to: string };

function inDateRange(createdAt: string, filter: DateFilter, range: DateRange = { from: "", to: "" }): boolean {
  if (filter === "all") return true;
  if (filter === "custom") {
    // Both ends are whole days, so an order placed at 11 pm on the last day is still included.
    const created = new Date(createdAt);
    if (range.from && created < new Date(`${range.from}T00:00:00`)) return false;
    if (range.to && created > new Date(`${range.to}T23:59:59.999`)) return false;
    return true;
  }
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from =
    filter === "today"
      ? startOfToday
      : filter === "7d"
        ? new Date(startOfToday.getTime() - 6 * 86400000)
        : filter === "30d"
          ? new Date(startOfToday.getTime() - 29 * 86400000)
          : new Date(now.getFullYear(), now.getMonth(), 1);
  return new Date(createdAt) >= from;
}

export function OrdersManager({ orders: initialOrders, initialQuery = "" }: { orders: Order[]; initialQuery?: string }) {
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [selectedStatusTab, setSelectedStatusTab] = useState<string>("all");
  const [paymentFilter, setPaymentFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "highest" | "lowest">("newest");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [customRange, setCustomRange] = useState<DateRange>({ from: "", to: "" });
  const [view, setView] = useState<"orders" | "books">("orders");
  const [bookFilter, setBookFilter] = useState("all");
  const [amountFilter, setAmountFilter] = useState("all");
  const [partnerFilter, setPartnerFilter] = useState<PartnerFilter>("all");
  const [shipFilter, setShipFilter] = useState<ShipFilter>("all");
  const [cityFilter, setCityFilter] = useState<CityFilter>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [pageState, setPageState] = useState({ key: "", page: 1 });
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOrders(initialOrders);
    // Keeps an open order up to date, e.g. right after a parcel is created.
    setSelectedOrder((prev) => (prev ? (initialOrders.find((o) => o.id === prev.id) ?? prev) : null));
  }, [initialOrders]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const stats = useMemo(() => {
    const totalOrders = orders.length;
    // Revenue is money actually received; unpaid orders are totalled separately.
    const paid = orders.filter((o) => paymentBucket(o) === "paid");
    const unpaid = orders.filter((o) => paymentBucket(o) === "pending");
    const paidRevenue = paid.reduce((sum, o) => sum + (Number(o.total_amount) || 0) - refundedTotal(o) - codReduction(o), 0);
    const pendingAmount = unpaid.reduce((sum, o) => sum + (Number(o.total_amount) || 0) - codReduction(o), 0);
    // Unpaid online orders stay "pending" and are not to be dispatched. COD orders start as "confirmed".
    const unsent = orders.filter(
      (o) =>
        (o.order_status === "confirmed" || o.shipment_status === "partial") &&
        !o.payment_status?.startsWith("refund") &&
        hasUnshipped(o)
    );
    const heldPreorders = unsent.filter((o) => o.is_preorder).length;
    const toDispatch = unsent.length - heldPreorders;
    // Booked with the courier but not picked up yet: it turns "shipped" only after the courier's first scan.
    const awaitingPickup = orders.filter((o) => o.order_status === "confirmed" && o.awb_number).length;
    const shippedOrders = orders.filter((o) => o.order_status === "shipped").length;
    const deliveredOrders = orders.filter((o) => o.order_status === "delivered").length;

    return {
      totalOrders,
      paidRevenue,
      paidCount: paid.length,
      pendingAmount,
      pendingPaymentCount: unpaid.length,
      toDispatch,
      heldPreorders,
      awaitingPickup,
      shippedOrders,
      deliveredOrders,
    };
  }, [orders]);

  // Revenue vs the previous month, shown on the Total Revenue card.
  const trends = useMemo(() => {
    const now = new Date();
    const live = (o: Order) => paymentBucket(o) === "paid";
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const sumBetween = (from: Date, to: Date) =>
      orders
        .filter((o) => live(o) && new Date(o.created_at) >= from && new Date(o.created_at) < to)
        .reduce((sum, o) => sum + (Number(o.total_amount) || 0) - refundedTotal(o) - codReduction(o), 0);
    const thisMonth = sumBetween(startOfMonth, new Date(now.getFullYear(), now.getMonth() + 1, 1));
    const lastMonth = sumBetween(startOfLastMonth, startOfMonth);
    // No percentage when last month had no sales — "100%" there would be misleading.
    const change = lastMonth > 0 ? ((thisMonth - lastMonth) / lastMonth) * 100 : null;
    return { change };
  }, [orders]);

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: orders.length,
      pending: 0,
      confirmed: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
      payment_failed: 0,
    };
    orders.forEach((o) => {
      if (counts[o.order_status] !== undefined) {
        counts[o.order_status]++;
      }
    });
    return counts;
  }, [orders]);

  // Every book that appears in an order, for the book filter.
  const bookOptions = useMemo(() => {
    const titles = new Map<string, string>();
    for (const order of orders) {
      for (const item of order.order_items ?? []) titles.set(bookKey(item), item.product_name);
    }
    return [...titles.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [orders]);

  // Every order total, for the amount filter (e.g. all ₹375 orders of one offer).
  const amountOptions = useMemo(() => {
    const counts = new Map<number, number>();
    for (const order of orders) {
      const amount = Number(order.total_amount) || 0;
      counts.set(amount, (counts.get(amount) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0] - b[0]);
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders
      .filter((order) => {
        if (selectedStatusTab !== "all" && order.order_status !== selectedStatusTab) {
          return false;
        }

        if (paymentFilter === "paid" && paymentBucket(order) !== "paid") {
          return false;
        }
        if (
          paymentFilter === "cod" &&
          !order.payment_method?.toLowerCase().includes("cod") &&
          !order.payment_status?.toLowerCase().includes("cod")
        ) {
          return false;
        }
        if (paymentFilter === "pending" && paymentBucket(order) !== "pending") {
          return false;
        }
        if (paymentFilter === "failed" && paymentBucket(order) !== null) {
          return false;
        }

        if (!inDateRange(order.created_at, dateFilter, customRange)) return false;

        if (bookFilter !== "all" && !order.order_items?.some((i) => bookKey(i) === bookFilter)) {
          return false;
        }

        if (amountFilter !== "all" && (Number(order.total_amount) || 0) !== Number(amountFilter)) {
          return false;
        }

        if (partnerFilter !== "all" && !orderPartners(order).includes(partnerFilter)) return false;

        if (shipFilter !== "all") {
          const closed = order.order_status === "cancelled" || order.order_status === "payment_failed";
          // With a book chosen only that book counts: the order's other books may well still be to send.
          const left = remainingQuantities(order);
          const toSend =
            bookFilter === "all" ? hasUnshipped(order) : (order.order_items ?? []).some((i) => bookKey(i) === bookFilter && (left[i.id] ?? 0) > 0);
          if (shipFilter === "unshipped" && (closed || !toSend)) return false;
          if (shipFilter === "shipped" && (closed || toSend)) return false;
          if (shipFilter === "failed" && order.shipment_status !== "failed") return false;
        }

        if (cityFilter === "indore" && !isIndore(order)) return false;
        if (cityFilter === "other" && isIndore(order)) return false;

        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchOrderNum = order.order_number?.toLowerCase().includes(q);
          const matchCustName = order.customer_name?.toLowerCase().includes(q);
          const matchCustEmail = order.customer_email?.toLowerCase().includes(q);
          const matchCustPhone = order.customer_phone?.toLowerCase().includes(q);
          const matchAwb = orderAwbs(order).some((awb) => awb.toLowerCase().includes(q));
          const matchCity = order.city?.toLowerCase().includes(q);
          const matchItems = order.order_items?.some((i) =>
            i.product_name?.toLowerCase().includes(q)
          );

          if (
            !matchOrderNum &&
            !matchCustName &&
            !matchCustEmail &&
            !matchCustPhone &&
            !matchAwb &&
            !matchCity &&
            !matchItems
          ) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === "newest") {
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        }
        if (sortBy === "oldest") {
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        }
        if (sortBy === "highest") {
          return b.total_amount - a.total_amount;
        }
        if (sortBy === "lowest") {
          return a.total_amount - b.total_amount;
        }
        return 0;
      });
  }, [orders, selectedStatusTab, paymentFilter, dateFilter, customRange, bookFilter, amountFilter, partnerFilter, shipFilter, cityFilter, searchQuery, sortBy]);

  // The books that go into the Indian Courier file: only the chosen one when a book filter is on.
  const bulkOnly = useMemo(
    () => (bookFilter === "all" ? undefined : (item: { book_id?: string | null; product_name: string }) => (item.book_id ?? item.product_name) === bookFilter),
    [bookFilter],
  );

  // Only one page of rows is rendered; thousands at once freeze the browser. Totals, search and export still use every order.
  const filterKey = [selectedStatusTab, paymentFilter, dateFilter, customRange.from, customRange.to, bookFilter, amountFilter, partnerFilter, shipFilter, cityFilter, searchQuery, sortBy, pageSize].join("|");
  const rowsPerPage = pageSize || Math.max(1, filteredOrders.length);
  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / rowsPerPage));
  // Changing any filter starts again from page 1.
  const page = Math.min(pageState.key === filterKey ? pageState.page : 1, totalPages);
  const pageStart = (page - 1) * rowsPerPage;
  const pageOrders = filteredOrders.slice(pageStart, pageStart + rowsPerPage);
  const goToPage = (next: number) => {
    setPageState({ key: filterKey, page: Math.min(Math.max(1, Math.trunc(next) || 1), totalPages) });
    tableRef.current?.scrollIntoView({ block: "start" });
  };

  // The header checkbox picks every order matching the filters, on all pages, not only the rows shown.
  const allVisibleSelected = filteredOrders.length > 0 && filteredOrders.every((o) => selectedIds.has(o.id));
  const toggleAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const o of filteredOrders) {
        if (allVisibleSelected) next.delete(o.id);
        else next.add(o.id);
      }
      return next;
    });
  };
  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exportToCSV = () => {
    const exportRows = selectedIds.size > 0 ? orders.filter((o) => selectedIds.has(o.id)) : filteredOrders;
    const headers = [
      "Order Number",
      "Date",
      "Customer Name",
      "Email",
      "Phone",
      "Shipping Address",
      "City",
      "State",
      "Pincode",
      "Books",
      "Total Copies",
      "Total Amount",
      "Refunded Amount",
      "Cancelled Books",
      "Payment Method",
      "Payment Status",
      "Order Status",
      "Shipment Status",
      "Shipping Partner",
      "AWB Number",
    ];

    const rows = exportRows.map((o) => [
      o.order_number,
      new Date(o.created_at).toISOString(),
      o.customer_name,
      o.customer_email,
      o.customer_phone,
      o.shipping_address,
      o.city,
      o.state,
      o.pincode,
      (o.order_items ?? []).map((i) => `${i.product_name} x ${i.quantity || 1}`).join("; "),
      (o.order_items ?? []).reduce((sum, i) => sum + (i.quantity || 1), 0),
      o.total_amount,
      refundedTotal(o),
      (o.cancellations ?? []).flatMap((c) => c.items.map((line) => `${line.name} x ${line.quantity}`)).join("; "),
      o.payment_method,
      o.payment_status,
      o.order_status,
      o.shipment_status,
      orderPartners(o).map((id) => PARTNERS[id].label).join("; "),
      orderAwbs(o).join("; "),
    ]);

    downloadCsv(`Devanagari_Orders_${new Date().toISOString().split("T")[0]}.csv`, headers, rows);
  };

  const dateLabel =
    dateFilter === "custom" ? `${customRange.from || "Start"} to ${customRange.to || "Today"}` : DATE_LABELS[dateFilter];

  const activeFilters = [
    selectedStatusTab !== "all" && `Status: ${STATUS_CONFIG[selectedStatusTab]?.label ?? selectedStatusTab}`,
    paymentFilter !== "all" && PAYMENT_LABELS[paymentFilter],
    dateFilter !== "all" && dateLabel,
    bookFilter !== "all" && bookOptions.find(([key]) => key === bookFilter)?.[1],
    amountFilter !== "all" && `Amount: ₹${Number(amountFilter).toLocaleString("en-IN")}`,
    shipFilter !== "all" && SHIP_LABELS[shipFilter],
    cityFilter !== "all" && `City: ${CITY_LABELS[cityFilter]}`,
    searchQuery.trim() && `Search: ${searchQuery.trim()}`,
  ].filter((label): label is string => Boolean(label));

  const clearFilters = () => {
    setSearchQuery("");
    setSelectedStatusTab("all");
    setPaymentFilter("all");
    setDateFilter("all");
    setCustomRange({ from: "", to: "" });
    setBookFilter("all");
    setAmountFilter("all");
    setShipFilter("all");
    setCityFilter("all");
  };

  const failedRefunds = orders.filter(
    (o) => (o.refund_status === "failed" && o.payment_status === "paid") || o.part_refunds?.at(-1)?.status === "failed",
  );

  const dateInput = (field: "from" | "to") => (
    <label className="flex items-center gap-1.5 text-xs font-medium text-gray-600">
      {field === "from" ? "From" : "To"}
      <input
        type="date"
        value={customRange[field]}
        min={field === "to" ? customRange.from || undefined : undefined}
        max={field === "from" ? customRange.to || undefined : undefined}
        onChange={(e) => setCustomRange((prev) => ({ ...prev, [field]: e.target.value }))}
        className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-xs text-gray-700 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      />
    </label>
  );

  const dateSelect = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5">
        <Calendar className="h-3.5 w-3.5 text-gray-400" />
        <select
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value as DateFilter)}
          aria-label="Filter by date"
          className="cursor-pointer bg-transparent text-xs font-medium text-gray-700 focus:outline-none"
        >
          <option value="all">All Time</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="month">This month</option>
          <option value="custom">Custom range</option>
        </select>
      </div>
      {dateFilter === "custom" && (
        <>
          {dateInput("from")}
          {dateInput("to")}
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-rose-50/80 via-white to-white px-6 py-6 ring-1 ring-rose-100/70">
        <div className="pointer-events-none absolute -right-8 -top-14 h-48 w-48 rounded-full bg-rose-100/60 blur-2xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className={pageTitle}>Orders</h1>
            <p className="mt-1 text-sm text-gray-500">
              Track orders, payments, and shipments. Manage your store orders with ease.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <VerifyPaymentsButton />
            <SyncIthinkButton />
            <CancelledShipmentsButton onReady={(ids) => setSelectedIds(new Set(ids))} />
            <button type="button" onClick={exportToCSV} className={btnSecondary}>
              <Download className="mr-2 h-4 w-4" />
              {selectedIds.size > 0 ? `Export selected (${selectedIds.size})` : "Export CSV"}
            </button>
            <IccBulkCsvButton
              orders={selectedIds.size > 0 ? orders.filter((o) => selectedIds.has(o.id)) : filteredOrders}
              selected={selectedIds.size > 0}
              only={bulkOnly}
              bookTitle={bookOptions.find(([key]) => key === bookFilter)?.[1]}
            />
            <BulkRefundButton
              orders={selectedIds.size > 0 ? orders.filter((o) => selectedIds.has(o.id)) : filteredOrders}
              scope={selectedIds.size > 0 ? "selected" : activeFilters.length > 0 || partnerFilter !== "all" ? "filtered" : "all"}
              initialBook={bookFilter === "all" ? null : bookFilter}
            />
          </div>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {[
          {
            label: "Paid Revenue",
            value: `₹${stats.paidRevenue.toLocaleString("en-IN")}`,
            icon: IndianRupee,
            bg: "from-rose-50 to-white",
            tile: "bg-rose-100 text-rose-600",
            sub:
              trends.change === null ? (
                <span className="whitespace-nowrap text-gray-600">{stats.paidCount} paid orders</span>
              ) : (
                <span className={`inline-flex items-center gap-0.5 whitespace-nowrap font-medium ${trends.change < 0 ? "text-red-600" : "text-green-600"}`}>
                  {trends.change < 0 ? <ArrowDownRight className="h-3.5 w-3.5 shrink-0" /> : <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />}
                  {Math.round(Math.abs(trends.change))}% vs last month
                </span>
              ),
          },
          {
            label: "Unpaid Amount",
            value: `₹${stats.pendingAmount.toLocaleString("en-IN")}`,
            icon: AlertCircle,
            bg: "from-orange-50 to-white",
            tile: "bg-orange-100 text-orange-600",
            sub: <span className="text-gray-600">{stats.pendingPaymentCount} orders pending</span>,
          },
          {
            label: "Total Orders",
            value: String(stats.totalOrders),
            icon: ShoppingBag,
            bg: "from-blue-50 to-white",
            tile: "bg-blue-100 text-blue-600",
            sub: <span className="text-gray-600">All time</span>,
          },
          {
            label: "To Dispatch",
            value: String(stats.toDispatch),
            icon: Clock,
            bg: "from-amber-50 to-white",
            tile: "bg-amber-100 text-amber-600",
            sub: <span className="text-gray-600">{stats.heldPreorders > 0 ? `+ ${stats.heldPreorders} pre-orders on hold` : "Ready to ship"}</span>,
          },
          {
            label: "Awaiting Pickup",
            value: String(stats.awaitingPickup),
            icon: Package,
            bg: "from-cyan-50 to-white",
            tile: "bg-cyan-100 text-cyan-700",
            sub: <span className="text-gray-600">Booked, courier not collected</span>,
          },
          {
            label: "Shipped",
            value: String(stats.shippedOrders),
            icon: Truck,
            bg: "from-emerald-50 to-white",
            tile: "bg-emerald-100 text-emerald-600",
            sub: <span className="text-gray-600">In transit</span>,
          },
          {
            label: "Delivered",
            value: String(stats.deliveredOrders),
            icon: CheckCircle2,
            bg: "from-violet-50 to-white",
            tile: "bg-violet-100 text-violet-600",
            sub: (
              <span className="text-gray-600">
                {stats.totalOrders > 0 ? `${Math.round((stats.deliveredOrders / stats.totalOrders) * 100)}% of all orders` : "0%"}
              </span>
            ),
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className={`${card} min-w-0 bg-gradient-to-br ${kpi.bg} p-3`}
            >
              {/* The value gets the full card width, so large amounts are never cut off */}
              <div className="flex items-center gap-2">
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${kpi.tile}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <p className="min-w-0 text-xs font-medium leading-tight text-gray-700">{kpi.label}</p>
              </div>
              <p className="mt-2.5 text-lg font-bold tabular-nums text-gray-900 [overflow-wrap:anywhere] 2xl:text-xl">{kpi.value}</p>
              <p className="mt-0.5 text-xs leading-snug">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      <PartnerStats
        orders={orders}
        active={partnerFilter}
        onPick={(next) => {
          setPartnerFilter(next);
          setView("orders");
        }}
      />

      {failedRefunds.length > 0 && (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <span className="font-semibold">
              {failedRefunds.length} refund{failedRefunds.length === 1 ? "" : "s"} failed. The money has not gone back to the customer:
            </span>{" "}
            <span className="font-mono text-xs">{failedRefunds.map((o) => o.order_number).join(", ")}</span>
          </p>
        </div>
      )}

      {/* View switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-gray-100 p-1 text-sm">
          {(
            [
              ["orders", "All Orders"],
              ["books", "Book-wise"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              aria-pressed={view === id}
              className={`rounded-md px-4 py-1.5 font-semibold transition ${
                view === id ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {view === "books" && dateSelect}
      </div>

      {view === "books" ? (
        <div className="space-y-4">
          {dateFilter !== "all" && (
            <FilteredStats
              orders={orders.filter((o) => inDateRange(o.created_at, dateFilter, customRange))}
              bookFilter="all"
              filters={[dateLabel]}
              onClear={() => setDateFilter("all")}
            />
          )}
        <BookWiseOrders
          orders={orders.filter((o) => inDateRange(o.created_at, dateFilter, customRange))}
          onViewOrders={(key) => {
            // Show every confirmed and pending order for this book, whatever was filtered before.
            setSearchQuery("");
            setSelectedStatusTab("all");
            setPaymentFilter("all");
            setBookFilter(key);
            setView("orders");
          }}
        />
        </div>
      ) : (
        <>
      {/* Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 pb-3">
          {[
            { id: "all", label: "All" },
            { id: "pending", label: "Pending" },
            { id: "confirmed", label: "Confirmed" },
            { id: "shipped", label: "Shipped" },
            { id: "delivered", label: "Delivered" },
            { id: "cancelled", label: "Cancelled" },
            { id: "payment_failed", label: "Payment Failed" },
          ].map((tab) => {
            const isCur = selectedStatusTab === tab.id;
            const count = tabCounts[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedStatusTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  isCur
                    ? "bg-brand-600 text-white"
                    : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-full px-1.5 text-[10px] font-semibold ${
                    isCur ? "bg-white/20" : "bg-gray-100 text-gray-600"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative max-w-lg flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by order #, customer, email, phone, city, or AWB"
              className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm text-gray-900 placeholder-gray-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dateSelect}

            <div className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5">
              <BookOpen className="h-3.5 w-3.5 text-gray-400" />
              <select
                value={bookFilter}
                onChange={(e) => setBookFilter(e.target.value)}
                aria-label="Filter by book"
                className="max-w-[190px] cursor-pointer truncate bg-transparent text-xs font-medium text-gray-700 focus:outline-none"
              >
                <option value="all">All Books</option>
                {bookOptions.map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5">
              <IndianRupee className="h-3.5 w-3.5 text-gray-400" />
              <select
                value={amountFilter}
                onChange={(e) => setAmountFilter(e.target.value)}
                aria-label="Filter by order amount"
                className="cursor-pointer bg-transparent text-xs font-medium text-gray-700 focus:outline-none"
              >
                <option value="all">All Amounts</option>
                {amountOptions.map(([amount, count]) => (
                  <option key={amount} value={String(amount)}>
                    ₹{amount.toLocaleString("en-IN")} ({count})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5">
              <CreditCard className="h-3.5 w-3.5 text-gray-400" />
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="cursor-pointer bg-transparent text-xs font-medium text-gray-700 focus:outline-none"
              >
                <option value="all">All Payments</option>
                <option value="paid">Paid Only</option>
                <option value="cod">COD Orders</option>
                <option value="pending">Unpaid (Pending)</option>
                <option value="failed">Failed / Cancelled</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5">
              <Truck className="h-3.5 w-3.5 text-gray-400" />
              <select
                value={shipFilter}
                onChange={(e) => setShipFilter(e.target.value as ShipFilter)}
                aria-label="Filter by shipping"
                className="cursor-pointer bg-transparent text-xs font-medium text-gray-700 focus:outline-none"
              >
                {(Object.keys(SHIP_LABELS) as ShipFilter[]).map((id) => (
                  <option key={id} value={id}>
                    {SHIP_LABELS[id]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5">
              <MapPin className="h-3.5 w-3.5 text-gray-400" />
              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value as CityFilter)}
                aria-label="Filter by delivery city"
                className="cursor-pointer bg-transparent text-xs font-medium text-gray-700 focus:outline-none"
              >
                {(Object.keys(CITY_LABELS) as CityFilter[]).map((id) => (
                  <option key={id} value={id}>
                    {CITY_LABELS[id]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5">
              <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="cursor-pointer bg-transparent text-xs font-medium text-gray-700 focus:outline-none"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="highest">Amount: High to Low</option>
                <option value="lowest">Amount: Low to High</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {activeFilters.length > 0 && (
        <FilteredStats orders={filteredOrders} bookFilter={bookFilter} filters={activeFilters} onClear={clearFilters} />
      )}

      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-rose-200 bg-rose-50/60 px-4 py-2.5 text-sm text-gray-700">
          <span className="font-semibold text-gray-900">{selectedIds.size} selected</span>
          {filteredOrders.some((o) => !selectedIds.has(o.id)) && (
            <button
              type="button"
              onClick={() => setSelectedIds((prev) => new Set([...prev, ...filteredOrders.map((o) => o.id)]))}
              className="text-xs font-semibold text-brand-600 hover:underline"
            >
              Select all {filteredOrders.length} matching orders
            </button>
          )}
          <button type="button" onClick={() => setSelectedIds(new Set())} className="text-xs font-medium text-gray-500 hover:underline">
            Clear selection
          </button>
          <div className="ml-auto">
            <BulkShipButton
              orders={orders.filter((o) => selectedIds.has(o.id))}
              only={bulkOnly}
              bookTitle={bookOptions.find(([key]) => key === bookFilter)?.[1]}
              onShipped={(ids) =>
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  for (const id of ids) next.delete(id);
                  return next;
                })
              }
            />
          </div>
        </div>
      )}

      {/* Orders table */}
      <div ref={tableRef} className={card + " scroll-mt-20 overflow-hidden"}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="whitespace-nowrap border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase tracking-wider text-gray-700">
                <th className="w-8 px-2 py-3">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleAll}
                    aria-label={`Select all ${filteredOrders.length} matching orders`}
                    title={`Select all ${filteredOrders.length} matching orders`}
                    className="h-4 w-4 cursor-pointer rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                  />
                </th>
                <th className="px-2 py-3">Order #</th>
                <th className="px-2 py-3">Customer</th>
                <th className="px-2 py-3">Items</th>
                <th className="px-2 py-3">Payment</th>
                <th className="px-2 py-3">Status</th>
                <th className="px-2 py-3">Shipment</th>
                <th className="px-2 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-sm">
              {pageOrders.map((order) => {
                const isPaid = order.payment_status?.toLowerCase() === "paid";
                const isCOD =
                  order.payment_method?.toLowerCase().includes("cod") ||
                  order.payment_status?.toLowerCase().includes("cod");
                const cleanPhone = (order.customer_phone ?? "").replace(/\D/g, "");
                const isExpress = order.shipping_method === "express";

                const initials = (order.customer_name ?? "Customer")
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase();

                return (
                  <tr key={order.id} className={selectedIds.has(order.id) ? "bg-rose-50/50" : "transition hover:bg-gray-50"}>
                    <td className="w-8 px-2 py-4 align-top">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(order.id)}
                        onChange={() => toggleOne(order.id)}
                        aria-label={`Select order ${order.order_number}`}
                        className="mt-1 h-4 w-4 cursor-pointer rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                      />
                    </td>
                    {/* Order number */}
                    <td className="px-2 py-4 align-top">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="whitespace-nowrap rounded bg-gray-100 px-2 py-0.5 font-mono text-xs font-semibold text-gray-900">
                            {order.order_number}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(order.order_number, order.id)}
                            title="Copy order number"
                            className="rounded p-1 text-gray-600 hover:bg-gray-200 hover:text-gray-700"
                          >
                            {copiedId === order.id ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                        {isExpress && (
                          <span
                            className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              needsPriorityDispatch(order)
                                ? "bg-red-50 text-red-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            <Zap className="h-2.5 w-2.5" />
                            {needsPriorityDispatch(order) ? "Express · Dispatch Now" : "Express"}
                          </span>
                        )}
                        <div className="whitespace-nowrap text-xs">
                          <div className="font-medium text-gray-700">
                            {new Date(order.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                          </div>
                          <div className="mt-0.5 text-gray-600">
                            {new Date(order.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Customer */}
                    <td className="px-2 py-4 align-top">
                      <div className="flex items-start gap-2">
                        <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-semibold text-gray-600 2xl:flex">
                          {initials}
                        </div>
                        <div className="min-w-0 max-w-[170px] space-y-0.5 2xl:max-w-[210px]">
                          <p className="truncate font-medium text-gray-900">
                            {order.customer_name ?? "Guest"}
                          </p>
                          <p className="truncate text-xs text-gray-700">
                            {order.customer_email ?? "No email"}
                          </p>
                          <div className="flex items-center gap-2 pt-1">
                            {order.customer_phone && (
                              <a
                                href={`tel:${order.customer_phone}`}
                                className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-gray-700 hover:text-brand-600"
                              >
                                <Phone className="h-3 w-3" />
                                {order.customer_phone}
                              </a>
                            )}
                            {cleanPhone && (
                              <a
                                href={`https://wa.me/91${cleanPhone}?text=Hello%20${encodeURIComponent(order.customer_name || "")},%20we%20are%20processing%20your%20Devanagari%20Publication%20book%20order%20${encodeURIComponent(order.order_number)}!`}
                                target="_blank"
                                rel="noreferrer"
                                title="Message on WhatsApp"
                                className="rounded p-1 text-emerald-700 hover:bg-emerald-50"
                              >
                                <WhatsAppIcon className="h-4 w-4" />
                              </a>
                            )}
                          </div>
                          {order.city && (
                            <span className="flex items-center gap-1 pt-0.5 text-xs text-gray-600" title={`${order.city}, ${order.state ?? ""}`}>
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {order.city}, {order.state ?? ""}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Items */}
                    <td className="px-2 py-4 align-top">
                      <ul className="space-y-2">
                        {(order.order_items ?? []).map((item, idx) => (
                          <li key={item.id || idx} className="flex items-start gap-1.5" title={item.product_name}>
                            <div className="flex h-11 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-gray-100 text-gray-300">
                              {item.books?.image_url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={sized(item.books.image_url, 200)} alt="" loading="lazy" className="h-full w-full object-cover" />
                              ) : (
                                <BookOpen className="h-3 w-3" />
                              )}
                            </div>
                            <div className="w-[120px]">
                              <p className="line-clamp-2 text-xs font-medium leading-relaxed text-gray-700">{item.product_name}</p>
                              <span className="text-xs font-semibold text-gray-700">Qty: {item.quantity || 1}</span>
                              <BookStatus order={order} item={item} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </td>

                    {/* Total & payment */}
                    <td className="px-2 py-4 align-top">
                      <div className="space-y-1">
                        <span className="font-semibold text-gray-900">
                          ₹{order.total_amount?.toLocaleString("en-IN")}
                        </span>
                        <div>
                          {order.refund_status === "failed" && order.payment_status === "paid" ? (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                              <AlertCircle className="h-3 w-3" /> Refund Failed
                            </span>
                          ) : order.payment_status?.startsWith("refund") ? (
                            <span
                              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                                order.refund_status === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-violet-50 text-violet-700"
                              }`}
                            >
                              {order.refund_status === "completed" ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                              {order.refund_status === "completed"
                                ? "Refund Completed"
                                : order.payment_status === "refunded"
                                  ? "Refund Started"
                                  : "Refund Check"}
                            </span>
                          ) : isPaid ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" /> Paid
                            </span>
                          ) : isCOD ? (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700">
                              <Clock className="h-3 w-3" /> COD
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700">
                              <AlertCircle className="h-3 w-3" /> {order.payment_status}
                            </span>
                          )}
                        </div>
                        {refundedTotal(order) > 0 && (
                          <span className="block whitespace-nowrap text-xs font-medium text-violet-700">
                            Book refund ₹{refundedTotal(order).toLocaleString("en-IN")}
                          </span>
                        )}
                        {codReduction(order) > 0 && (
                          <span className="block whitespace-nowrap text-xs font-medium text-rose-700">
                            Collect only ₹{((Number(order.total_amount) || 0) - codReduction(order)).toLocaleString("en-IN")}
                          </span>
                        )}
                        <span className="block text-xs capitalize text-gray-600">
                          {order.payment_method || order.payment_gateway || "Online"}
                        </span>
                      </div>
                    </td>

                    {/* Status */}
                    <td className="px-2 py-4 align-top">
                      <InlineOrderStatusSelect
                        key={`${order.id}-${order.order_status}`}
                        orderId={order.id}
                        currentStatus={order.order_status}
                        locked={Boolean(order.payment_status?.startsWith("refund"))}
                        onUpdated={(newStatus) => {
                          setOrders((prev) =>
                            prev.map((o) =>
                              o.id === order.id ? { ...o, order_status: newStatus } : o
                            )
                          );
                        }}
                      />
                    </td>

                    {/* Shipment */}
                    <td className="px-2 py-4 align-top">
                      <div className="space-y-1.5">
                        {order.shipments?.length ? (
                          <ParcelList order={order} compact />
                        ) : order.awb_number ? (
                          <div>
                            <PartnerBadge partner="ithink" />
                            <div className="flex items-center gap-1 font-mono text-xs font-semibold text-indigo-700">
                              <Truck className="h-3 w-3" />
                              {order.awb_number}
                            </div>
                            <div className="mt-1">
                              <TrackShipmentButton awb={order.awb_number} />
                            </div>
                          </div>
                        ) : order.shipment_status === "failed" ? (
                          <span className="block text-xs font-semibold text-red-700">Shipment failed</span>
                        ) : order.is_preorder ? null : (
                          <span className="block text-xs text-gray-600">Unfulfilled</span>
                        )}
                        {/* Kept in one place so the dialog stays open while the list above changes. */}
                        {hasUnshipped(order) &&
                          (order.order_status === "cancelled" ? (
                            <span className="block text-xs font-medium text-rose-600">Do not ship</span>
                          ) : order.is_preorder ? (
                            <PreorderHold
                              orderId={order.id}
                              shipDate={order.expected_ship_date}
                              onReleased={() =>
                                setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, is_preorder: false } : o)))
                              }
                            />
                          ) : (
                            <CreateShipmentButton order={order} isExpress={isExpress} />
                          ))}
                      </div>
                    </td>

                    {/* Actions */}
                    <td className="px-2 py-4 align-top text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          className={btnSecondary + " px-2.5 py-1.5 text-xs"}
                        >
                          <Eye className="mr-1 h-3.5 w-3.5" />
                          View
                        </button>
                        <DeleteButton
                          iconOnly
                          action={deleteOrder}
                          id={order.id}
                          itemName={order.order_number}
                          confirmMessage="The order and its items will be permanently removed, including the sales record. This cannot be undone."
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-6 py-16 text-center">
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-400 ring-1 ring-rose-100">
                      <PackageSearch className="h-8 w-8" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-gray-900">No orders found</h3>
                    <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500">
                      Try adjusting your search, status, date or payment filter.
                    </p>
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="mt-5 inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-brand-600 shadow-sm transition hover:bg-rose-50"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      Reset Filters
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filteredOrders.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600">
            <p>
              Showing <span className="font-semibold text-gray-900">{pageStart + 1}–{pageStart + pageOrders.length}</span> of{" "}
              <span className="font-semibold text-gray-900">{filteredOrders.length}</span>
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs">
                Per page
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="cursor-pointer rounded-md border border-gray-300 bg-white px-2 py-1.5 text-xs font-medium text-gray-700 focus:outline-none"
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size || "All"}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => goToPage(page - 1)}
                disabled={page <= 1}
                className={btnSecondary + " px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"}
              >
                Previous
              </button>
              <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
                Page
                <input
                  key={`${filterKey}-${page}`}
                  type="number"
                  min={1}
                  max={totalPages}
                  defaultValue={page}
                  aria-label="Go to page"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") goToPage(Number(e.currentTarget.value));
                  }}
                  onBlur={(e) => {
                    if (Number(e.currentTarget.value) !== page) goToPage(Number(e.currentTarget.value));
                  }}
                  className="w-14 rounded-md border border-gray-300 bg-white px-2 py-1.5 text-center text-xs font-medium text-gray-700 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
                of {totalPages}
              </label>
              <button
                type="button"
                onClick={() => goToPage(page + 1)}
                disabled={page >= totalPages}
                className={btnSecondary + " px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
        </>
      )}

      {selectedOrder && (
        <OrderDetailsModal
          key={selectedOrder.id}
          order={selectedOrder}
          related={customerOrders(selectedOrder, orders)}
          onOpenOrder={setSelectedOrder}
          onClose={() => setSelectedOrder(null)}
          onStatusChange={(newStatus) => {
            setOrders((prev) =>
              prev.map((o) => (o.id === selectedOrder.id ? { ...o, order_status: newStatus } : o))
            );
            setSelectedOrder((prev) => (prev ? { ...prev, order_status: newStatus } : null));
          }}
          onPaymentChange={(values) => {
            setOrders((prev) => prev.map((o) => (o.id === selectedOrder.id ? { ...o, ...values } : o)));
            setSelectedOrder((prev) => (prev ? { ...prev, ...values } : null));
          }}
          onPhoneSaved={(phone) =>
            setOrders((prev) => prev.map((o) => (o.id === selectedOrder.id ? { ...o, customer_phone: phone } : o)))
          }
          onAddressSaved={(saved) => {
            const values = {
              shipping_address: saved.address,
              landmark: saved.landmark || null,
              city: saved.city,
              state: saved.state,
              pincode: saved.pincode,
            };
            setOrders((prev) => prev.map((o) => (o.id === selectedOrder.id ? { ...o, ...values } : o)));
            setSelectedOrder((prev) => (prev ? { ...prev, ...values } : null));
          }}
          onPreorderReleased={() => {
            setOrders((prev) => prev.map((o) => (o.id === selectedOrder.id ? { ...o, is_preorder: false } : o)));
            setSelectedOrder((prev) => (prev ? { ...prev, is_preorder: false } : null));
          }}
        />
      )}
    </div>
  );
}

function InlineOrderStatusSelect({
  orderId,
  currentStatus,
  locked = false,
  onUpdated,
}: {
  orderId: string;
  currentStatus: string;
  locked?: boolean;
  onUpdated: (newStatus: string) => void;
}) {
  const [status, setStatus] = useState(currentStatus);
  const [isPending, startTransition] = useTransition();

  const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;

  return (
    <select
      value={status}
      disabled={isPending || locked}
      onChange={(e) => {
        const val = e.target.value;
        setStatus(val);
        startTransition(async () => {
          const res = await updateOrderStatus(orderId, val).catch(() => ({ error: "Connection problem." }));
          if (!res?.error) {
            onUpdated(val);
          } else {
            // Show what is really saved, and say why.
            setStatus(currentStatus);
            window.alert(`Status was not changed. ${res.error}`);
          }
        });
      }}
      className={`w-fit cursor-pointer gap-2 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${cfg.bg} ${cfg.text} ${cfg.border} focus:outline-none focus:ring-1 focus:ring-brand-500`}
    >
      {STATUS_OPTIONS.map((opt) => (
        <option key={opt.value} value={opt.value} className="bg-white text-gray-900">
          {opt.label}
        </option>
      ))}
    </select>
  );
}

function CardTitle({ icon: Icon, children }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-600">
      <Icon className="h-3.5 w-3.5" />
      {children}
    </h4>
  );
}

/** Payment or shipment status, coloured so it can be read at a glance. */
function StatusPill({ status, children }: { status: string | null; children: React.ReactNode }) {
  const value = status ?? "";
  const colour =
    value === "paid" || value === "created"
      ? "bg-emerald-50 text-emerald-700"
      : value === "failed"
        ? "bg-red-50 text-red-700"
        : value === "partial" || value === "processing" || value.startsWith("refund")
          ? "bg-blue-50 text-blue-700"
          : "bg-amber-50 text-amber-700";
  return <span className={`rounded-full px-2.5 py-0.5 font-medium capitalize ${colour}`}>{children}</span>;
}

function OrderDetailsModal({
  order,
  onClose,
  onStatusChange,
  onPaymentChange,
  onPreorderReleased,
  onAddressSaved,
  onPhoneSaved,
  related,
  onOpenOrder,
}: {
  order: Order;
  related: Order[];
  onOpenOrder: (order: Order) => void;
  onClose: () => void;
  onStatusChange: (status: string) => void;
  onPaymentChange: (values: { order_status: string; payment_status: string; refund_status?: string | null }) => void;
  onPreorderReleased: () => void;
  onAddressSaved: (address: DeliveryAddress) => void;
  onPhoneSaved: (phone: string) => void;
}) {
  const isExpress = order.shipping_method === "express";
  const items = order.order_items ?? [];
  // The number and address can be corrected only until a shipment exists; the server enforces the same rule.
  const canEditDelivery =
    ["pending", "confirmed"].includes(order.order_status) &&
    ["pending", "failed"].includes(order.shipment_status ?? "") &&
    !order.awb_number;
  const cleanPhone = (order.customer_phone ?? "").replace(/\D/g, "");

  // Why an unpaid order was not paid, read from PayU when the order is opened.
  const unpaid = order.payment_method === "online" && ["pending", "failed"].includes(order.payment_status);
  const [reason, setReason] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => {
    if (!unpaid) return;
    let cancelled = false;
    const show = (text: string) => {
      if (!cancelled) setReason({ id: order.id, text });
    };
    getPaymentReason(order.id)
      .then((text) => show(text ?? ""))
      .catch(() => show(""));
    return () => {
      cancelled = true;
    };
  }, [order.id, unpaid]);
  const reasonText = reason?.id === order.id ? reason.text : null;

  const getStepState = (step: "placed" | "confirmed" | "shipped" | "delivered") => {
    const s = order.order_status;
    if (s === "cancelled") return "cancelled";
    if (step === "placed") return "done";
    if (step === "confirmed") {
      return s === "confirmed" || s === "shipped" || s === "delivered" ? "done" : "pending";
    }
    if (step === "shipped") {
      return s === "shipped" || s === "delivered" ? "done" : "pending";
    }
    if (step === "delivered") {
      return s === "delivered" ? "done" : "pending";
    }
    return "pending";
  };

  const stepTimestamp = (step: "placed" | "confirmed" | "shipped" | "delivered") => {
    const raw =
      step === "placed"
        ? order.created_at
        : step === "confirmed"
          ? order.confirmed_at
          : step === "shipped"
            ? order.shipped_at
            : order.delivered_at;
    if (!raw) return null;
    return new Date(raw).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-[860px] flex-col overflow-hidden rounded-2xl bg-gray-50 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`h-1.5 shrink-0 ${STATUS_CONFIG[order.order_status]?.dot ?? "bg-gray-400"}`} />
        {/* Header: stays in view while the order scrolls */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 bg-white px-5 py-4 sm:px-6">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-mono text-lg font-bold text-gray-900">{order.order_number}</h3>
              <CopyButton text={order.order_number} label="Copy" />
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                  STATUS_CONFIG[order.order_status]?.bg ?? "bg-gray-100"
                } ${STATUS_CONFIG[order.order_status]?.text ?? "text-gray-700"}`}
              >
                {STATUS_CONFIG[order.order_status]?.label ?? order.order_status}
              </span>
              {isExpress && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  <Zap className="h-3 w-3" /> Express
                </span>
              )}
            </div>
            <p className="text-xs text-gray-700">
              {new Date(order.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
              {" · "}
              {items.reduce((sum, item) => sum + item.quantity, 0)} book(s)
            </p>
          </div>

          <div className="flex shrink-0 items-start gap-3">
            <div className="text-right">
              <p className="text-lg font-bold tabular-nums text-gray-900">₹{order.total_amount}</p>
              <p className="text-xs text-gray-700">{order.payment_method === "cod" ? "Cash on Delivery" : "Online"}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full p-1.5 text-gray-600 hover:bg-gray-100 hover:text-gray-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {/* Fulfillment progress */}
        <div className="mb-4 rounded-xl border border-gray-200 bg-white px-2 py-4 shadow-sm">
          <div className="flex items-start">
            {[
              { id: "placed", label: "Placed", icon: ShoppingBag },
              { id: "confirmed", label: "Confirmed", icon: CheckCircle2 },
              { id: "shipped", label: "Shipped", icon: Truck },
              { id: "delivered", label: "Delivered", icon: Home },
            ].map((st, i, arr) => {
              const step = st.id as "placed" | "confirmed" | "shipped" | "delivered";
              const isDone = getStepState(step) === "done";
              const nextDone = i < arr.length - 1 && getStepState(arr[i + 1].id as typeof step) === "done";
              const Icon = st.icon;
              return (
                <div key={st.id} className="relative flex flex-1 flex-col items-center text-center">
                  {i < arr.length - 1 && (
                    <div className={`absolute left-1/2 top-[17px] h-1 w-full ${nextDone ? "bg-emerald-500" : "bg-gray-100"}`} />
                  )}
                  <div
                    className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full ${
                      isDone ? "bg-emerald-600 text-white ring-4 ring-emerald-50" : "border border-gray-200 bg-white text-gray-500"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className={`mt-2 text-xs font-semibold ${isDone ? "text-gray-900" : "text-gray-600"}`}>{st.label}</span>
                  <span className="mt-0.5 text-xs text-gray-600">{stepTimestamp(step) ?? "—"}</span>
                </div>
              );
            })}
          </div>
          {order.order_status === "cancelled" && (
            <p className="mx-2 mt-3 rounded-md bg-red-50 px-3 py-2 text-center text-xs font-semibold text-red-700">
              This order is cancelled.
            </p>
          )}
          {isUnpaidOnline(order) && order.order_status !== "cancelled" && (
            <p className="mx-2 mt-3 rounded-md bg-red-50 px-3 py-2 text-center text-xs font-semibold text-red-700">
              Payment of ₹{order.total_amount} has not been received.
            </p>
          )}
        </div>

        {/* Info grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <CardTitle icon={User}>Customer</CardTitle>
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold uppercase text-brand-700">
                {(order.customer_name ?? "Guest").trim().charAt(0) || "G"}
              </span>
              <p className="min-w-0 break-words text-base font-semibold text-gray-900">{order.customer_name ?? "Guest"}</p>
            </div>
            <div className="divide-y divide-gray-200/70 rounded-lg bg-gray-50">
              <CustomerPhone
                key={order.id}
                orderId={order.id}
                phone={order.customer_phone}
                editable={canEditDelivery}
                onSaved={onPhoneSaved}
              />
              <div className="flex items-center gap-2.5 px-3 py-1.5">
                <Mail className="h-3.5 w-3.5 shrink-0 text-gray-500" />
                <span className="min-w-0 flex-1 break-all text-xs text-gray-900">{order.customer_email ?? "—"}</span>
                {order.customer_email && <CopyButton iconOnly text={order.customer_email} label="Copy email" />}
              </div>
            </div>
            <div className="mt-auto flex items-center gap-2 border-t border-gray-100 pt-3">
              {cleanPhone && (
                <a
                  href={`https://wa.me/91${cleanPhone}?text=Hello%20${encodeURIComponent(order.customer_name || "")},%20we%20are%20processing%20your%20Devanagari%20Publication%20book%20order%20${encodeURIComponent(order.order_number)}!`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <WhatsAppIcon className="h-4 w-4" /> WhatsApp
                </a>
              )}
              {order.customer_phone && (
                <a
                  href={`tel:${order.customer_phone}`}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                >
                  <Phone className="h-3 w-3" /> Call
                </a>
              )}
            </div>
          </div>

          <DeliveryAddressCard
            key={order.id}
            orderId={order.id}
            name={order.customer_name ?? "Customer"}
            phone={order.customer_phone ?? "no phone"}
            address={{
              address: order.shipping_address ?? "",
              landmark: order.landmark ?? "",
              city: order.city ?? "",
              state: order.state ?? "",
              pincode: order.pincode ?? "",
            }}
            editable={canEditDelivery}
            saveAction={adminUpdateOrderAddress}
            variant="admin"
            onSaved={onAddressSaved}
          >
            <div className="flex items-center justify-between gap-2 border-t border-gray-100 pt-2.5 text-xs text-gray-700">
              {isExpress ? (
                <span className="flex items-center gap-1 font-medium text-amber-700">
                  <Zap className="h-3.5 w-3.5" /> Express Delivery
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <Truck className="h-3.5 w-3.5" /> Standard Delivery
                </span>
              )}
              <CopyButton
                label="Copy address"
                text={[
                  order.customer_name,
                  order.shipping_address,
                  order.landmark ? `Landmark: ${order.landmark}` : "",
                  [order.city, order.state, order.pincode].filter(Boolean).join(", "),
                  order.customer_phone ? `Phone: ${order.customer_phone}` : "",
                ]
                  .filter(Boolean)
                  .join("\n")}
              />
            </div>
          </DeliveryAddressCard>

          <div className="space-y-2.5 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <CardTitle icon={CreditCard}>Payment</CardTitle>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-700">Method</span>
              <span className="font-medium capitalize text-gray-900">
                {order.payment_method ?? "Online"} {order.payment_gateway ? `(${order.payment_gateway})` : ""}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-700">Status</span>
              <StatusPill status={order.payment_status}>{order.payment_status}</StatusPill>
            </div>
            {unpaid && reasonText !== "" && (
              <p className="rounded-md bg-red-50 px-2.5 py-2 text-xs font-medium text-red-700">
                {reasonText === null ? "Checking the reason with PayU..." : `Maybe: ${reasonText}`}
              </p>
            )}
            {order.payment_id && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-700">Payment ID</span>
                <span className="max-w-[160px] truncate font-mono text-gray-800">{order.payment_id}</span>
              </div>
            )}
            {isUnpaidOnline(order) && order.order_status !== "cancelled" && (
              <UnpaidActions
                order={order}
                related={related}
                onPaid={() => onPaymentChange({ order_status: "confirmed", payment_status: "paid" })}
              />
            )}
            <RefundControls key={order.id} order={order} onChange={onPaymentChange} />
            <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-3 empty:hidden">
              <BookRefunds key={`books-${order.id}`} order={order} />
              <BookCancels key={`cancels-${order.id}`} order={order} />
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <CardTitle icon={Truck}>Shipment</CardTitle>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-700">Status</span>
              {/* A parcel Indian Courier has not booked yet has not gone anywhere. */}
              {["partial", "created"].includes(order.shipment_status ?? "") && order.shipments?.length && order.shipments.every(awaitingBooking) ? (
                <StatusPill status="pending">Booking pending</StatusPill>
              ) : (
                <StatusPill status={order.shipment_status}>
                  {order.shipment_status === "partial" ? "Partially shipped" : (order.shipment_status ?? "Unfulfilled")}
                </StatusPill>
              )}
            </div>
            {(order.shipments?.length ? order.shipments.some((p) => partnerOf(p) === "ithink") : order.awb_number) ? (
              <IthinkLiveStatus key={order.id} orderId={order.id} />
            ) : null}
            {order.shipments?.length ? <ParcelList order={order} /> : null}
            {order.shipment_status === "partial" && order.shipment_error && (
              <p className="text-xs text-red-600">Last attempt failed: {order.shipment_error}</p>
            )}
            {!order.shipments?.length && order.awb_number && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-700">AWB Number</span>
                <span className="font-mono font-medium text-gray-900">{order.awb_number}</span>
              </div>
            )}
            {isUnpaidOnline(order) && order.order_status !== "cancelled" && (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" /> Not paid. Do not ship yet.
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              {order.order_status === "cancelled" ? (
                <span className="text-xs font-medium text-rose-600">Order cancelled — do not ship.</span>
              ) : order.is_preorder ? (
                <PreorderHold orderId={order.id} shipDate={order.expected_ship_date} onReleased={onPreorderReleased} />
              ) : (
                <CreateShipmentButton order={order} isExpress={isExpress} />
              )}
              {!order.shipments?.length && order.awb_number && <TrackShipmentButton awb={order.awb_number} />}
            </div>
          </div>
        </div>

        {/* Items */}
        <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-100 px-4 py-3">
            <CardTitle icon={BookOpen}>Items ({items.length})</CardTitle>
          </div>

          <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-gray-200 bg-gray-50/60 uppercase tracking-wide text-gray-700">
              <tr>
                <th className="px-4 py-2">Book</th>
                <th className="px-4 py-2">SKU</th>
                <th className="px-4 py-2 text-center">Qty</th>
                <th className="px-4 py-2 text-right">Price</th>
                <th className="px-4 py-2 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {items.map((item) => {
                const thumb = item.books?.image_url;
                return (
                  <tr key={item.id}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="relative h-11 w-8 shrink-0 overflow-hidden rounded border border-gray-200 bg-gray-100">
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={sized(thumb, 200)} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-gray-500">
                              <BookOpen className="h-3.5 w-3.5" />
                            </div>
                          )}
                        </div>
                        <div>
                          <p className="font-medium text-gray-900">{item.product_name}</p>
                          <BookStatus order={order} item={item} />
                          {item.book_id && (
                            <Link
                              href={`/product/${item.book_id}`}
                              target="_blank"
                              className="mt-0.5 flex items-center gap-1 text-xs text-brand-600 hover:underline"
                            >
                              View on site
                              <ExternalLink className="h-2.5 w-2.5" />
                            </Link>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-gray-700">{item.product_sku ?? "—"}</td>
                    <td className="px-4 py-3 text-center font-medium text-gray-900">{item.quantity}</td>
                    <td className="px-4 py-3 text-right text-gray-800">₹{item.unit_price}</td>
                    <td className="px-4 py-3 text-right font-medium text-gray-900">
                      ₹{item.unit_price * item.quantity}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>

        {/* Totals */}
        <div className="space-y-2 border-t border-gray-200 bg-gray-50/60 px-4 py-4 text-xs">
          {order.subtotal_amount != null && (
            <div className="flex justify-between text-gray-800">
              <span>Subtotal</span>
              <span className="font-medium text-gray-900">₹{order.subtotal_amount}</span>
            </div>
          )}
          {(order.discount_amount ?? 0) > 0 && (
            <div className="flex justify-between font-medium text-emerald-600">
              <span>Coupon Discount {order.coupon_code ? `(${order.coupon_code})` : ""}</span>
              <span>-₹{order.discount_amount}</span>
            </div>
          )}
          <div className="flex justify-between text-gray-800">
            <span>Shipping</span>
            <span className="font-medium text-gray-900">
              {(order.shipping_charge ?? 0) > 0 ? `₹${order.shipping_charge}` : "Free"}
            </span>
          </div>
          {(order.cod_fee ?? 0) > 0 && (
            <div className="flex justify-between text-gray-800">
              <span>COD Handling Fee</span>
              <span className="font-medium text-gray-900">₹{order.cod_fee}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-gray-200 pt-3 text-sm font-semibold text-gray-900">
            <span>Total</span>
            <span>₹{order.total_amount}</span>
          </div>
        </div>

        </div>
        <CustomerHistory orders={related} onOpen={onOpenOrder} />
        </div>

        {/* Footer: status and Close are always reachable */}
        <div className="flex items-center justify-between gap-3 border-t border-gray-200 bg-white px-5 py-3 sm:px-6">
          <InlineOrderStatusSelect
            key={`${order.id}-${order.order_status}`}
            orderId={order.id}
            currentStatus={order.order_status}
            locked={Boolean(order.payment_status?.startsWith("refund"))}
            onUpdated={(s) => onStatusChange(s)}
          />
          <div className="flex items-center gap-2">
            {(order.payment_status === "paid" || order.payment_method === "cod") && (
              <Link href={`/account/invoice/${order.id}`} target="_blank" className={btnSecondary}>
                Invoice
              </Link>
            )}
            <button type="button" onClick={onClose} className={btnSecondary}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
