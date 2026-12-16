"use client";

import type { CertificateDesignFont } from "@atlas/contracts/certificates/certificate-design-document";
import type { ImportedLine, LineRole } from "./build-imported-design";
import { CERTIFICATE_FIELDS, type CertificateFieldKey } from "./certificate-fields";
import { FontChoiceRow, LineChoice } from "./import-choices";
import type { FileFont } from "./import-fonts";

export type AddedField = CertificateFieldKey | "qr";

const ADDABLE: ReadonlyArray<{ key: AddedField; label: string }> = [
  ...CERTIFICATE_FIELDS.filter((field) => field.key !== "verification_url"),
  { key: "qr", label: "QR code" },
];

const headingClassName = "text-sm font-semibold text-[var(--admin-on-surface)]";
const hintClassName = "text-sm text-[var(--admin-on-surface-variant)]";

/** What was found in the file, and what each part of it becomes. */
export function ImportDetails({
  name,
  onName,
  found,
  others,
  roles,
  onRole,
  placed,
  added,
  onAdded,
  fonts,
  uploadedFonts,
  onFont,
  onUploadFont,
  disabled,
}: {
  name: string;
  onName: (name: string) => void;
  /** Lines with a tag, or one the person has changed. */
  found: readonly ImportedLine[];
  others: readonly ImportedLine[];
  roles: Readonly<Record<string, LineRole>>;
  onRole: (lineId: string, role: LineRole) => void;
  /** Details the file itself has a place for. */
  placed: ReadonlySet<string>;
  added: readonly AddedField[];
  onAdded: (added: AddedField[]) => void;
  fonts: readonly FileFont[];
  uploadedFonts: readonly CertificateDesignFont[];
  onFont: (fontName: string, value: string) => void;
  onUploadFont: (fontName: string, file: File) => void;
  disabled: boolean;
}) {
  const missing = ADDABLE.filter((field) => !placed.has(field.key));
  const choices = (lines: readonly ImportedLine[]) =>
    lines.map((line) => (
      <LineChoice
        key={line.id}
        line={line}
        role={roles[line.id]}
        disabled={disabled}
        onChange={(role) => {
          onRole(line.id, role);
        }}
      />
    ));
  return (
    <>
      <label className="block">
        <span className={headingClassName}>Template name</span>
        <input
          value={name}
          maxLength={120}
          disabled={disabled}
          onChange={(event) => {
            onName(event.target.value);
          }}
          className="mt-2 w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface-low)] px-4 py-2.5 text-sm text-[var(--admin-on-surface)] outline-none focus:border-[var(--admin-primary)] focus:ring-2 focus:ring-[var(--admin-primary)]/30"
        />
      </label>

      {found.length > 0 ? (
        <section>
          <h3 className={headingClassName}>Found in your file</h3>
          <div className="mt-3 space-y-4">{choices(found)}</div>
        </section>
      ) : null}

      <section>
        <h3 className={headingClassName}>Add to the certificate</h3>
        <div className="mt-3 space-y-2.5">
          {missing.map((field) => (
            <label
              key={field.key}
              className="flex items-center gap-2.5 text-sm text-[var(--admin-on-surface)]"
            >
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--admin-primary)]"
                checked={added.includes(field.key)}
                disabled={disabled}
                onChange={(event) => {
                  onAdded(
                    event.target.checked
                      ? [...added, field.key]
                      : added.filter((key) => key !== field.key),
                  );
                }}
              />
              {field.label}
            </label>
          ))}
          <p className={hintClassName}>
            {missing.length === 0
              ? "Your file has every detail already."
              : "You can move these in the designer."}
          </p>
        </div>
      </section>

      {fonts.length > 0 ? (
        <section>
          <h3 className={headingClassName}>Fonts</h3>
          <div className="mt-3 space-y-4">
            {fonts.map((font) => (
              <FontChoiceRow
                key={font.name}
                font={font}
                uploaded={uploadedFonts}
                disabled={disabled}
                onChoose={(value) => {
                  onFont(font.name, value);
                }}
                onUpload={(file) => {
                  onUploadFont(font.name, file);
                }}
              />
            ))}
          </div>
        </section>
      ) : null}

      {others.length > 0 ? (
        <details>
          <summary
            className={`cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-primary)] ${headingClassName}`}
          >
            Other text ({others.length})
          </summary>
          <p className={`mt-2 ${hintClassName}`}>
            This stays exactly as you drew it. Change a line if it should be filled in or edited
            later.
          </p>
          <div className="mt-3 space-y-4">{choices(others)}</div>
        </details>
      ) : null}
    </>
  );
}
