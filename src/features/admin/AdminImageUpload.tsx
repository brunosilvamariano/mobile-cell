"use client";
import AdminIcon from "./AdminIcon";

export default function AdminImageUpload({ label, hint = "JPG, PNG ou WebP · até 5 MB", disabled = false, compact = false, onFile }: {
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
    <span><strong>{label}</strong><small>{hint}</small></span>
  </label>;
}
