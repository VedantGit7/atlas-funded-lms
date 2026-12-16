"use client";

import { useRef, useState } from "react";
import {
  CERTIFICATE_FONTS,
  primaryFontFamily,
} from "@atlas/contracts/certificates/certificate-fonts.catalog";
import type { CertificateDesignFont } from "@atlas/contracts/certificates/certificate-design-document";
import { uploadedFontValue } from "../certificate-import/match-font";
import { CERTIFICATE_FONT_ACCEPT, uploadCertificateFont } from "./certificate-fonts-client";

/** Every font a certificate can print with: the built-in ones and the academy's own. */
export function StudioFontSelect({
  value,
  uploaded,
  onChange,
  ...rest
}: {
  value: string;
  uploaded: readonly CertificateDesignFont[];
  onChange: (fontFamily: string) => void;
  id?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const own = [...new Set(uploaded.map((font) => font.family))].sort();
  const known =
    CERTIFICATE_FONTS.some((font) => font.value === value) ||
    own.some((family) => uploadedFontValue(family) === value);
  return (
    <select
      {...rest}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    >
      {known ? null : <option value={value}>{primaryFontFamily(value)}</option>}
      {own.length > 0 ? (
        <optgroup label="Your fonts">
          {own.map((family) => (
            <option key={family} value={uploadedFontValue(family)}>
              {family}
            </option>
          ))}
        </optgroup>
      ) : null}
      <optgroup label="Built in">
        {CERTIFICATE_FONTS.map((font) => (
          <option key={font.value} value={font.value}>
            {font.label}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

export function StudioFontUpload({
  onUploaded,
}: {
  onUploaded: (font: CertificateDesignFont) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      onUploaded(await uploadCertificateFont(file));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The font couldn't be uploaded.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={CERTIFICATE_FONT_ACCEPT}
        aria-label="Upload a font"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
      <button
        type="button"
        className="cert-studio__btn cert-studio__btn--ghost cert-studio__btn--sm"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? "Uploading…" : "Upload a font"}
      </button>
      <p className="cert-studio__muted">
        TTF, OTF or WOFF2, up to 2 MB. Only upload fonts you have the right to use.
      </p>
      {error ? (
        <p className="cert-studio__field-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
