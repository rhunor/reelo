"use client";

import { useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { FilePickButton } from "@/components/file-pick-button";

// `capture="environment"` opens the phone's rear camera straight away (desktop browsers
// still show a file picker) — used for on-site photos in field agents' visit reports.
export function PhotoUploader({
  value,
  onChange,
  capture,
}: {
  value: string[];
  onChange: (urls: string[]) => void;
  capture?: "environment" | "user";
}) {
  const { t } = useI18n();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFiles(files: File[]) {
    if (files.length === 0) return;
    setError(null);
    setUploading(true);

    try {
      const signatureRes = await fetch("/api/uploads/cloudinary-signature", { method: "POST" });
      if (!signatureRes.ok) {
        const data = await signatureRes.json().catch(() => null);
        throw new Error(data?.error ?? t("camera.uploadFailed"));
      }
      const { cloudName, apiKey, timestamp, signature, folder } = await signatureRes.json();

      const uploadedUrls: string[] = [];
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("api_key", apiKey);
        formData.append("timestamp", String(timestamp));
        formData.append("signature", signature);
        formData.append("folder", folder);

        const uploadRes = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
          method: "POST",
          body: formData,
        });

        if (!uploadRes.ok) {
          throw new Error(t("camera.uploadFailed"));
        }

        const uploadData = await uploadRes.json();
        uploadedUrls.push(uploadData.secure_url);
      }

      onChange([...value, ...uploadedUrls]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div>
      <FilePickButton
        accept="image/*"
        capture={capture}
        disabled={uploading}
        icon={capture ? "camera" : "photo"}
        label={t(capture ? "camera.take" : "upload.addPhotos")}
        onFiles={handleFiles}
      />
      {uploading && <p className="mt-1 text-xs text-foreground/50">{t("upload.uploading")}</p>}
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
      {value.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {value.map((url) => (
            <div key={url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary Cloudinary URLs, not worth configuring next/image remote patterns for a small preview thumbnail */}
              <img src={url} alt="" className="h-20 w-full rounded-md object-cover" />
              <button
                type="button"
                onClick={() => onChange(value.filter((existing) => existing !== url))}
                className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-xs text-white"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
