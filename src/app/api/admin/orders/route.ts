import type { NextRequest } from "next/server";
import { isAdmin } from "@/lib/require-admin";
import { createClient } from "@/lib/supabase/server";
import { loadOrdersChunk } from "@/lib/admin-orders";

export const maxDuration = 60;

const NO_STORE = { "cache-control": "private, no-store" };

/** One chunk of the admin orders list. Admin only. */
export async function GET(request: NextRequest) {
  try {
    if (!(await isAdmin())) return Response.json({ error: "Please sign in as an admin." }, { status: 401, headers: NO_STORE });
    const from = Number(request.nextUrl.searchParams.get("from") ?? "0");
    if (!Number.isInteger(from) || from < 0 || from > 1_000_000) {
      return Response.json({ error: "Invalid request." }, { status: 400, headers: NO_STORE });
    }
    return Response.json(await loadOrdersChunk(await createClient(), from), { headers: NO_STORE });
  } catch (error) {
    console.error("Admin orders request failed", error);
    return Response.json({ error: "Could not load orders." }, { status: 500, headers: NO_STORE });
  }
}
