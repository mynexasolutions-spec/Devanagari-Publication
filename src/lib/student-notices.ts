import { createAdminClient } from "@/lib/supabase/admin";
import { fetchParcels, fetchCancellations, fetchPartRefunds, remainingQuantities, withParcels, type ShippableItem } from "@/lib/parcels";
import type { Student } from "@/lib/notice-shared";

// Server only: reads every order with the service role, so callers must have checked for an admin.

// Order confirmations and sign-up codes share the same daily email limit, so a notice never uses all of it.
export const RESERVED_CREDITS = 50;

export type WaitingBook = {
  bookId: string;
  title: string;
  /** Email -> customer name. One entry per student, however many orders they placed. */
  students: Map<string, string>;
};

type OrderRow = {
  id: string;
  order_number: string | null;
  customer_name: string | null;
  customer_email: string | null;
  order_status: string | null;
  awb_number: string | null;
  order_items: (ShippableItem & { book_id: string | null })[];
};

const PAGE = 1000;

/**
 * Everyone who paid (or chose COD), oldest order first, and for every book the students who have not been sent
 * that book yet.
 */
export async function readAudience(): Promise<{ students: Map<string, Student>; books: Map<string, WaitingBook> }> {
  const admin = createAdminClient();
  const orders: OrderRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("orders")
      .select("id,order_number,customer_name,customer_email,order_status,awb_number,order_items(id,book_id,product_name,quantity,unit_price)")
      .not("order_status", "in", "(cancelled,payment_failed)")
      .or("payment_status.eq.paid,payment_method.eq.cod")
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not read orders: ${error.message}`);
    orders.push(...((data ?? []) as unknown as OrderRow[]));
    if ((data?.length ?? 0) < PAGE) break;
  }

  const students = new Map<string, Student>();
  const books = new Map<string, WaitingBook>();
  for (const order of withParcels(orders, await fetchParcels(admin), await fetchPartRefunds(admin), await fetchCancellations(admin))) {
    const email = order.customer_email?.trim().toLowerCase();
    if (!email) continue;
    const known = students.get(email);
    students.set(email, {
      email,
      name: order.customer_name?.trim() || known?.name || "",
      orders: [known?.orders, order.order_number].filter(Boolean).join(", "),
    });

    if (order.order_status === "delivered") continue;
    // Marked shipped by hand, without parcels: nothing is waiting.
    if (!order.shipments.length && order.order_status === "shipped") continue;
    const left = remainingQuantities(order);
    for (const item of order.order_items) {
      if (!item.book_id || !left[item.id]) continue;
      const book = books.get(item.book_id) ?? { bookId: item.book_id, title: item.product_name.trim(), students: new Map<string, string>() };
      book.students.set(email, order.customer_name?.trim() || "");
      books.set(item.book_id, book);
    }
  }
  return { students, books };
}

export const waitingByBook = async () => (await readAudience()).books;
