// Browser side of a signed upload straight to ImageKit. /api/imagekit/auth only signs for a signed-in admin.

const LONGEST_SIDE = 2400;

/** A smaller copy of a photo with no visible loss, or the file itself when that would not help. */
export async function shrinkImage(file: File): Promise<{ blob: Blob; name: string }> {
  const untouched = { blob: file as Blob, name: file.name };
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 300 * 1024) return untouched;
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const smaller = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
    // A browser that cannot write WebP hands back a PNG instead; keep the original then.
    if (!smaller || smaller.type !== "image/webp" || smaller.size > file.size * 0.9) return untouched;
    return { blob: smaller, name: file.name.replace(/\.[^.]*$/, "") + ".webp" };
  } catch {
    return untouched;
  }
}

export async function uploadToImageKit(file: Blob, filename: string): Promise<string> {
  const publicKey = process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY;
  if (!publicKey) throw new Error("Uploads are not configured.");

  const signed = await fetch("/api/imagekit/auth", { method: "POST" });
  const auth = await signed.json().catch(() => null);
  if (!signed.ok || !auth?.signature) throw new Error(auth?.error || "Could not sign the upload.");

  const form = new FormData();
  form.append("file", file, filename);
  form.append("fileName", filename);
  form.append("folder", "/devanagari/uploads");
  form.append("useUniqueFileName", "true");
  form.append("publicKey", publicKey);
  form.append("token", auth.token);
  form.append("expire", String(auth.expire));
  form.append("signature", auth.signature);

  const response = await fetch("https://upload.imagekit.io/api/v1/files/upload", { method: "POST", body: form });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.url) throw new Error(body?.message || "ImageKit rejected the upload.");
  return String(body.url);
}
