"use client";

import { useActionState, useState } from "react";
import ImageKitUpload from "./ImageKitUpload";
import type { ActionResult } from "@/actions/books";
import type { Database } from "@/types/database";
import { createAuthor } from "@/actions/authors";
import { btnPrimary, inputCls, labelCls } from "./ui";

type Author = Database["public"]["Tables"]["authors"]["Row"];

export function AuthorForm({
  action = createAuthor,
  author,
}: {
  action?: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
  author?: Author;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const [imageUrl, setImageUrl] = useState(author?.image_url ?? "");

  return (
    <form action={formAction} className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {state.error && (
        <div className="rounded-md bg-red-50 p-3 text-sm text-brand-700 md:col-span-2">
          {state.error}
        </div>
      )}
      {author && <input type="hidden" name="id" value={author.id} />}
      <div>
        <label className={labelCls}>Name *</label>
        <input name="name" required defaultValue={author?.name ?? ""} className={inputCls} placeholder="Author name" />
      </div>
      <div>
        <label className={labelCls}>Role</label>
        <input name="role" defaultValue={author?.role ?? ""} className={inputCls} placeholder="e.g. Author, Editor" />
      </div>
      <div>
        <label className={labelCls}>Short Role</label>
        <input name="short_role" defaultValue={author?.short_role ?? ""} className={inputCls} placeholder="e.g. Author" />
      </div>
      <div>
        <label className={labelCls}>Photo</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            name="image_url"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            className={inputCls}
            placeholder="https://ik.imagekit.io/... or paste image URL"
          />
          <ImageKitUpload
            className="shrink-0 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
            onUploaded={setImageUrl}
          >
            Upload
          </ImageKitUpload>
        </div>
      </div>
      <div className="md:col-span-2">
        <label className={labelCls}>Bio</label>
        <textarea name="bio" rows={3} defaultValue={author?.bio ?? ""} className={inputCls} placeholder="Short biography" />
      </div>
      <div className="md:col-span-2">
        <label className={labelCls}>Social Links (optional)</label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <input name="youtube_url" defaultValue={author?.youtube_url ?? ""} className={inputCls} placeholder="YouTube URL" />
          </div>
          <div>
            <input name="linkedin_url" defaultValue={author?.linkedin_url ?? ""} className={inputCls} placeholder="LinkedIn URL" />
          </div>
          <div>
            <input name="twitter_url" defaultValue={author?.twitter_url ?? ""} className={inputCls} placeholder="X/Twitter URL" />
          </div>
          <div>
            <input name="instagram_url" defaultValue={author?.instagram_url ?? ""} className={inputCls} placeholder="Instagram URL" />
          </div>
        </div>
      </div>
      <div className="md:col-span-2">
        <button type="submit" disabled={isPending} className={btnPrimary}>
          {isPending ? "Saving..." : author ? "Update Author" : "Add Author"}
        </button>
      </div>
    </form>
  );
}
