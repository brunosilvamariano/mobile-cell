"use client";
import AdminIcon from "./AdminIcon";
import { PRODUCT_IMAGE_DIMENSION_HINT, PRODUCT_IMAGE_FORMAT_HINT } from "@/lib/product-standards";

export default function AdminImageUpload({ label, hint = PRODUCT_IMAGE_FORMAT_HINT, disabled = false, compact = false, onFile }: {
  label: string;
  hint?: string;
  disabled?: boolean;
  compact?: boolean;
  onFile: (file: File) => void;
}) {
  return <label className={"admin-image-upload" + (compact ? " is-compact" : "")}>
    <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} disabled={disabled} onChange={event => {
      const file = event.target.files?.[0];
      if (file) onFile(file);
      event.target.value = "";
    }} />
    <span className="admin-image-upload-icon"><AdminIcon name="upload" /></span>
    <span><strong>{label}</strong><small>{hint}</small><small className="admin-image-dimension-hint">{PRODUCT_IMAGE_DIMENSION_HINT}</small></span>
  </label>;
}
