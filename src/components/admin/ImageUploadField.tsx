"use client";

import ImageKitUpload from "./ImageKitUpload";
import { Upload } from "lucide-react";
import { btnSecondary, inputCls, labelCls } from "./ui";

export default function ImageUploadField({ id, label, value, onChange }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return <div>
    <label htmlFor={id} className={labelCls}>{label}</label>
    <div className="mt-1 flex flex-col gap-2 sm:flex-row">
      <input id={id} value={value} onChange={event => onChange(event.target.value)} className={inputCls + " min-w-0"} placeholder="https://ik.imagekit.io/... or paste image URL" />
      <ImageKitUpload
        className={btnSecondary + " shrink-0 gap-2"}
        onUploaded={onChange}
      >
        <Upload className="h-4 w-4" />Upload image
      </ImageKitUpload>
    </div>
  </div>;
}
