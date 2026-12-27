import { createAdminClient } from "@/lib/supabase/admin";
import { allowed, reply } from "@/lib/erp-auth";
import { bookPhotos, onlineSales } from "@/lib/erp-online";
import type { ErpOrder, ErpRefund } from "@/lib/erp-summary";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Authors, their books and every website sale that earns royalty, for the ERP. Read only.
// Customer details are never selected from the database, so they cannot leak from here.

const PAGE = 1000;
const MAX_ORDERS = 100000;

export async function GET(request: Request) {
  if (!allowed(request)) return reply({ error: "Unauthorized" }, 401);

  try {
    const admin = createAdminClient();
    type Row = ErpOrder & { id: string };
    const orders: Row[] = [];
    for (let at = 0; ; at += PAGE) {
      // A partial answer would make the ERP drop sales, so refuse rather than cut the list short.
      if (at >= MAX_ORDERS) throw new Error("Too many orders for one reply");
      const { data, error } = await admin
        .from("orders")
        .select("id,created_at,total_amount,order_status,payment_status,payment_method,order_items(id,book_id,product_name,quantity,unit_price)")
        .order("created_at")
        .order("id")
        .range(at, at + PAGE - 1);
      if (error) throw error;
      orders.push(...(data as Row[]));
      if (data.length < PAGE) break;
    }

    const refunds = new Map<string, ErpRefund[]>();
    const ids = orders.map((o) => o.id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin
        .from("order_refunds")
        .select("order_id,amount,status,items")
        .in("order_id", ids.slice(i, i + 200));
      if (error) throw error;
      for (const r of data as (ErpRefund & { order_id: string })[]) {
        refunds.set(r.order_id, [...(refunds.get(r.order_id) ?? []), r]);
      }
    }

    const [authors, books] = await Promise.all([
      admin.from("authors").select("id,name").order("name"),
      admin.from("books").select("id,title,isbn,author,price,original_price,image_url,images").order("title"),
    ]);
    if (authors.error) throw authors.error;
    if (books.error) throw books.error;

    return reply({
      version: 1,
      authors: authors.data,
      books: books.data.map((b) => ({
        id: b.id, title: b.title, isbn: b.isbn ?? "", author: b.author ?? "",
        price: Number(b.price ?? 0), mrp: Number(b.original_price ?? b.price ?? 0),
        images: bookPhotos(b.image_url, b.images),
      })),
      ...onlineSales(orders.map((o) => ({ ...o, refunds: refunds.get(o.id) ?? [] }))),
    });
  } catch (error) {
    console.error("ERP online sales failed", error);
    return reply({ error: "Could not build the list" }, 500);
  }
}
