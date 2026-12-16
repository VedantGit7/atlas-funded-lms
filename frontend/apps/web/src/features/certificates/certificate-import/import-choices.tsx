"use client";

import { useId, useRef, useState } from "react";
import { Check, Upload } from "lucide-react";
import {
  CERTIFICATE_FONTS,
  primaryFontFamily,
} from "@atlas/contracts/certificates/certificate-fonts.catalog";
import type { CertificateDesignFont } from "@atlas/contracts/certificates/certificate-design-document";
import {
  DropdownField,
  dropdownItemClassName,
} from "../../studio/courses/admin-form-dropdown-shared";
import { CERTIFICATE_FONT_ACCEPT } from "../certificate-builder/certificate-fonts-client";
import { defaultRole, type ImportedLine, type LineRole } from "./build-imported-design";
import { CERTIFICATE_FIELDS } from "./certificate-fields";
import type { FileFont } from "./import-fonts";
import { uploadedFontValue } from "./match-font";

type Option<T extends string> = { value: T; label: string };

/** Above the import dialog. */
const MENU_LAYER = 95;

function Choice<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: React.ReactNode;
  value: T;
  options: ReadonlyArray<Option<T>>;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <DropdownField
      label={label}
      labelId={id}
      open={open}
      disabled={disabled}
      portalZIndex={MENU_LAYER}
      onToggle={() => {
        setOpen((current) => !current);
      }}
      triggerContent={options.find((option) => option.value === value)?.label ?? value}
    >
      <div className="overflow-y-auto bg-[var(--admin-surface)] p-1.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="option"
            aria-selected={option.value === value}
            className={dropdownItemClassName}
            onClick={() => {
              setOpen(false);
              onChange(option.value);
            }}
          >
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            {option.value === value ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : null}
          </button>
        ))}
      </div>
    </DropdownField>
  );
}

const labelOf = (key: string) =>
  CERTIFICATE_FIELDS.find((field) => field.key === key)?.label ?? key;

/** A label inside a sentence: "course title", but "certificate ID". */
const labelInside = (key: string) => {
  const label = labelOf(key);
  return label.charAt(0).toLowerCase() + label.slice(1);
};

function roleOptions(line: ImportedLine): Option<LineRole>[] {
  const reading = line.reading;
  const single = reading.kind === "field" && /^\{\{\w+\}\}$/.test(reading.template);
  const own = reading.kind === "field" ? reading.keys[0] : undefined;
  return [
    ...(reading.kind === "field"
      ? [
          {
            value: "field" as const,
            label: single
              ? labelOf(reading.keys[0] ?? "")
              : `Text with ${reading.keys.map(labelInside).join(" and ")}`,
          },
        ]
      : []),
    ...CERTIFICATE_FIELDS.filter((field) => !(single && field.key === own)).map((field) => ({
      value: field.key,
      label: field.label,
    })),
    { value: "qr", label: "QR code" },
    ...(line.formField ? [] : [{ value: "text" as const, label: "Text you can edit" }]),
    { value: "picture", label: line.formField ? "Leave out" : "Part of the picture" },
  ];
}

export function LineChoice({
  line,
  role,
  disabled,
  onChange,
}: {
  line: ImportedLine;
  role: LineRole | undefined;
  disabled: boolean;
  onChange: (role: LineRole) => void;
}) {
  const reading = line.reading;
  const check =
    role === undefined &&
    (reading.kind === "unknown"
      ? `${reading.tag} isn't a detail we know. Choose what it is.`
      : reading.kind !== "fixed" && !reading.sure
        ? "Our best guess. Check it's right."
        : null);
  return (
    <div>
      <Choice
        label={
          <span className="block truncate text-sm text-[var(--admin-on-surface)]" title={line.text}>
            {line.text}
          </span>
        }
        value={role ?? defaultRole(line)}
        options={roleOptions(line)}
        disabled={disabled}
        onChange={onChange}
      />
      {check ? (
        <p className="mt-1.5 text-xs font-medium text-[var(--admin-warning)]">{check}</p>
      ) : null}
    </div>
  );
}

export function FontChoiceRow({
  font,
  uploaded,
  disabled,
  onChoose,
  onUpload,
}: {
  font: FileFont;
  uploaded: readonly CertificateDesignFont[];
  disabled: boolean;
  onChoose: (value: string) => void;
  onUpload: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const own = [...new Set(uploaded.map((item) => item.family))];
  const options = [
    ...own.map((family) => ({ value: uploadedFontValue(family), label: family })),
    ...CERTIFICATE_FONTS.filter((item) => !own.includes(primaryFontFamily(item.value))).map(
      (item) => ({ value: item.value, label: item.label }),
    ),
  ];
  return (
    <div>
      <Choice
        label={
          <span className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-[var(--admin-on-surface)]">{font.label}</span>
            <span
              className={`shrink-0 text-xs font-medium ${
                font.match.exact ? "text-[var(--admin-success)]" : "text-[var(--admin-warning)]"
              }`}
            >
              {font.match.exact ? "Same font" : "Not in the studio"}
            </span>
          </span>
        }
        value={font.match.value}
        options={options}
        disabled={disabled}
        onChange={onChoose}
      />
      {font.match.exact ? null : (
        <>
          <input
            ref={inputRef}
            type="file"
            hidden
            accept={CERTIFICATE_FONT_ACCEPT}
            aria-label={`Upload ${font.label}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onUpload(file);
            }}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="mt-2 inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-[var(--admin-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-primary)] disabled:opacity-50"
          >
            <Upload className="h-4 w-4" aria-hidden />
            Upload {font.label}
          </button>
          <p className="mt-1 text-xs text-[var(--admin-on-surface-variant)]">
            TTF, OTF or WOFF2, up to 2 MB. Only upload fonts you have the right to use.
          </p>
        </>
      )}
    </div>
  );
}
