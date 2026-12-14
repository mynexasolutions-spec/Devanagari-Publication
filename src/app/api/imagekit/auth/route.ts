import { createHmac, randomUUID } from "node:crypto";
import { isAdmin } from "@/lib/require-admin";

const NO_STORE = { "cache-control": "private, no-store" };
const refuse = (error: string, status: number) => Response.json({ error }, { status, headers: NO_STORE });

// Signs one upload from the admin panel. Only a signed-in admin gets a signature. ImageKit accepts each
// token once, and only for the next ten minutes. The private key never leaves the server.
export async function POST() {
  try {
    if (!(await isAdmin())) return refuse("Please sign in as an admin.", 401);
    const privateKey = process.env.IMAGEKIT_PRIVATE_KEY?.trim();
    if (!privateKey) return refuse("Uploads are not configured.", 500);
    const token = randomUUID();
    const expire = Math.floor(Date.now() / 1000) + 600;
    const signature = createHmac("sha1", privateKey).update(token + expire).digest("hex");
    return Response.json({ token, expire, signature }, { headers: NO_STORE });
  } catch (error) {
    console.error("ImageKit signing failed", error);
    return refuse("Could not sign the upload.", 500);
  }
}
