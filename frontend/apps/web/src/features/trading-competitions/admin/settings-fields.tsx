"use client";

import { useId, useState, type ReactNode } from "react";
import { GamificationSelectField } from "../../gamification/components/GamificationSelectField";
import {
  fieldClassName,
  labelClassName,
  panelBodyClassName,
  panelClassName,
  panelHeaderClassName,
} from "../../gamification/gamification-admin-shared";

/** Small building blocks for the competition settings form (admin palette). */

export const hintClassName = "text-xs leading-relaxed text-[var(--admin-on-surface-variant)]";

export function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`${panelClassName} scroll-mt-24`}>
      <header className={panelHeaderClassName}>
        <div>
          <h2
            id={`${id}-title`}
            className="m-0 text-base font-semibold text-[var(--admin-on-surface)]"
          >
            {title}
          </h2>
          {description ? <p className={`m-0 mt-0.5 ${hintClassName}`}>{description}</p> : null}
        </div>
      </header>
      <div className={`${panelBodyClassName} grid gap-5 sm:grid-cols-2`}>{children}</div>
    </section>
  );
}

export function Field({
  label,
  hint,
  wide = false,
  labelHidden = false,
  children,
}: {
  label: string;
  hint?: string;
  wide?: boolean;
  labelHidden?: boolean;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={`flex flex-col gap-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <label htmlFor={id} className={labelHidden ? "sr-only" : labelClassName}>
        {label}
      </label>
      {children(id)}
      {hint ? <p className={`m-0 ${hintClassName}`}>{hint}</p> : null}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  hint,
  wide,
  disabled,
  multiline = false,
  maxLength,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  wide?: boolean;
  disabled?: boolean;
  multiline?: boolean;
  maxLength?: number;
  placeholder?: string;
  type?: "text" | "url" | "datetime-local" | "time";
}) {
  return (
    <Field label={label} {...(hint ? { hint } : {})} {...(wide ? { wide } : {})}>
      {(id) =>
        multiline ? (
          <textarea
            id={id}
            className={`${fieldClassName} min-h-28`}
            value={value}
            disabled={disabled}
            maxLength={maxLength}
            placeholder={placeholder}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
        ) : (
          <input
            id={id}
            type={type}
            className={fieldClassName}
            value={value}
            disabled={disabled}
            maxLength={maxLength}
            placeholder={placeholder}
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
        )
      }
    </Field>
  );
}

/** A number input that keeps the text while typing and reports a number (or null when empty). */
export function NumberField({
  label,
  value,
  onChange,
  hint,
  disabled,
  step = "any",
  suffix,
  labelHidden = false,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  hint?: string;
  disabled?: boolean;
  step?: string;
  suffix?: string;
  labelHidden?: boolean;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(value === null ? "" : String(value));
  }
  return (
    <Field label={label} labelHidden={labelHidden} {...(hint ? { hint } : {})}>
      {(id) => (
        <div className="relative">
          <input
            id={id}
            inputMode="decimal"
            step={step}
            className={`${fieldClassName} tabular-nums ${suffix ? "pr-14" : ""}`}
            value={text}
            disabled={disabled}
            onChange={(event) => {
              const next = event.target.value;
              setText(next);
              const trimmed = next.trim();
              const parsed = trimmed === "" ? null : Number(trimmed);
              if (parsed === null || Number.isFinite(parsed)) {
                setLast(parsed);
                onChange(parsed);
              }
            }}
          />
          {suffix ? (
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-xs font-semibold text-[var(--admin-on-surface-variant)]">
              {suffix}
            </span>
          ) : null}
        </div>
      )}
    </Field>
  );
}

/** A limit that can be switched off (null). */
export function LimitField({
  label,
  value,
  onChange,
  fallback,
  hint,
  disabled,
  suffix,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  /** The value to start from when the limit is switched on. */
  fallback: number;
  hint?: string;
  disabled?: boolean;
  suffix?: string;
}) {
  const on = value !== null;
  return (
    <div className="flex flex-col gap-1.5">
      <Toggle
        label={label}
        checked={on}
        disabled={disabled}
        onChange={(checked) => {
          onChange(checked ? fallback : null);
        }}
      />
      {on ? (
        <NumberField
          label={`${label}: value`}
          labelHidden
          value={value}
          onChange={(next) => {
            onChange(next ?? fallback);
          }}
          {...(disabled ? { disabled } : {})}
          {...(suffix ? { suffix } : {})}
        />
      ) : null}
      {hint ? <p className={`m-0 ${hintClassName}`}>{hint}</p> : null}
    </div>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  hint,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
  disabled?: boolean | undefined;
}) {
  return (
    <label className={`flex items-start gap-3 ${disabled ? "opacity-60" : ""}`}>
      <input
        type="checkbox"
        role="switch"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      <span
        aria-hidden="true"
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--admin-primary)] ${
          checked ? "bg-[var(--admin-primary)]" : "bg-[var(--admin-outline)]"
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-[var(--admin-surface)] shadow transition-transform ${
            checked ? "translate-x-4" : "translate-x-0.5"
          }`}
        />
      </span>
      <span className="flex flex-col">
        <span className="text-sm font-medium text-[var(--admin-on-surface)]">{label}</span>
        {hint ? <span className={hintClassName}>{hint}</span> : null}
      </span>
    </label>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  wide,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <span className={labelClassName}>{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="inline-flex w-fit flex-wrap gap-1 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)] p-1"
      >
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => {
                onChange(option.value);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                active
                  ? "bg-[var(--admin-surface)] text-[var(--admin-on-surface)] shadow-sm"
                  : "text-[var(--admin-on-surface-variant)] hover:text-[var(--admin-on-surface)]"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Select({
  label,
  value,
  options,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <GamificationSelectField
        label={label}
        value={value}
        options={options}
        onChange={onChange}
        {...(disabled ? { disabled } : {})}
      />
      {hint ? <p className={`m-0 ${hintClassName}`}>{hint}</p> : null}
    </div>
  );
}
