"use client";

import { useEffect, useRef, useState } from "react";
import ImageKitUpload from "./ImageKitUpload";
import { Upload, FileText, Video, ExternalLink, CheckCircle2, Loader2 } from "lucide-react";
import { uploadToImageKit } from "@/lib/imagekit-upload";

// ImageKit's free plan limit for one file. Raise it if the plan changes.
const PDF_MAX_BYTES = 25 * 1024 * 1024;
// Compression runs in the browser's memory, so very large files are not attempted.
const PDF_MAX_INPUT_BYTES = 100 * 1024 * 1024;
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

const buttonCls =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-xs font-bold text-gray-700 shadow-2xs transition hover:bg-gray-50 hover:text-gray-900 active:scale-95 disabled:cursor-wait disabled:opacity-60";

export default function MediaUploadField({
  name,
  label,
  kind,
  initialValue = "",
}: {
  name: string;
  label: string;
  kind: "file" | "video";
  initialValue?: string;
}) {
  const [value, setValue] = useState(initialValue);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({ text: "", failed: false });
  const textRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const Icon = kind === "file" ? FileText : Video;

  // Stops the book being saved while the PDF is still on its way.
  useEffect(() => {
    textRef.current?.setCustomValidity(busy ? "Wait for the PDF upload to finish." : "");
  }, [busy]);

  async function uploadPdf(file: File) {
    const fail = (text: string) => setNote({ text, failed: true });
    setNote({ text: "", failed: false });
    if (file.type !== "application/pdf") return fail("Choose a PDF file.");
    if (file.size > PDF_MAX_INPUT_BYTES) return fail("This PDF is too large. Paste a link instead.");
    try {
      setBusy("Compressing...");
      const { compressPdf } = await import("@/lib/pdf-compress");
      const original = new Uint8Array(await file.arrayBuffer());
      const result = await compressPdf(original);
      const sizes =
        result.length < original.length
          ? `Compressed ${mb(original.length)} to ${mb(result.length)}.`
          : `${mb(original.length)}, could not be made smaller without quality loss.`;
      if (result.length > PDF_MAX_BYTES) {
        return fail(`${sizes} ImageKit accepts up to ${mb(PDF_MAX_BYTES)}, so it was not uploaded.`);
      }
      setBusy("Uploading...");
      setValue(await uploadToImageKit(new Blob([result.slice()], { type: "application/pdf" }), file.name));
      setNote({ text: `Uploaded. ${sizes}`, failed: false });
    } catch (error) {
      fail(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label htmlFor={name} className="text-xs font-bold text-gray-700">
          {label}
        </label>
        {value && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600">
            <CheckCircle2 className="h-3 w-3" /> Attached
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400">
            <Icon className="h-4 w-4" />
          </div>
          <input
            ref={textRef}
            id={name}
            name={name}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-9 pr-8 text-xs font-medium text-gray-900 transition-all placeholder:text-gray-400 hover:border-gray-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
            placeholder={
              kind === "video" ? "https://youtube.com/... or direct MP4 URL" : "https://... or PDF file link"
            }
          />
          {value && (
            <a
              href={value}
              target="_blank"
              rel="noopener noreferrer"
              className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-brand-600"
              title="Open preview link in new tab"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        {kind === "file" ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) uploadPdf(file);
              }}
            />
            <button type="button" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)} className={buttonCls}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              {busy || "Upload PDF"}
            </button>
          </>
        ) : (
          <ImageKitUpload kind="video"
            className={buttonCls}
            onUploaded={setValue}
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Video
          </ImageKitUpload>
        )}
      </div>

      {kind === "file" && (
        <p role="status" className={`mt-1.5 text-[11px] ${note.failed ? "font-semibold text-red-600" : "text-gray-500"}`}>
          {note.text || "PDF is compressed without quality loss, then uploaded (max 25 MB)."}
        </p>
      )}
    </div>
  );
}
