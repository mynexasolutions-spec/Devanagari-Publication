"use client";

// The admin's "Upload" button: picks files, shrinks photos, sends them to ImageKit and gives back each address.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { shrinkImage, uploadToImageKit } from "@/lib/imagekit-upload";

const KINDS = {
  image: { types: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"], maxMb: 25, label: "PNG, JPG, WebP, GIF or AVIF picture" },
  video: { types: ["video/mp4", "video/webm", "video/quicktime"], maxMb: 100, label: "MP4, WebM or MOV video" },
};

export default function ImageKitUpload({
  kind = "image",
  multiple = false,
  className,
  onUploaded,
  children,
}: {
  kind?: keyof typeof KINDS;
  multiple?: boolean;
  className: string;
  onUploaded: (url: string) => void;
  children: ReactNode;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const guard = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Stops the form being saved while a file is still on its way.
  useEffect(() => {
    guard.current?.setCustomValidity(busy ? "Wait for the upload to finish." : "");
  }, [busy]);

  async function upload(files: File[]) {
    setError("");
    setBusy(true);
    try {
      for (const file of files) {
        const rules = KINDS[kind];
        if (!rules.types.includes(file.type)) throw new Error(`Choose a ${rules.label}.`);
        const ready = kind === "image" ? await shrinkImage(file) : { blob: file, name: file.name };
        if (ready.blob.size > rules.maxMb * 1024 * 1024) throw new Error(`${file.name} is larger than ${rules.maxMb} MB.`);
        onUploaded(await uploadToImageKit(ready.blob, ready.name));
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={picker}
        type="file"
        accept={KINDS[kind].types.join(",")}
        multiple={multiple}
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) void upload(files);
        }}
      />
      <input ref={guard} tabIndex={-1} aria-hidden="true" value="" onChange={() => {}} className="sr-only" />
      <button type="button" onClick={() => picker.current?.click()} disabled={busy} className={className}>
        {busy ? (
          <span className="inline-flex items-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Uploading...
          </span>
        ) : (
          children
        )}
      </button>
      {error && (
        <span role="alert" className="self-center text-xs font-medium text-red-600">
          {error}
        </span>
      )}
    </>
  );
}
