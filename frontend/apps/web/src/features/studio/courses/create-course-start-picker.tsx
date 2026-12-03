"use client";

import { useId, type ReactNode } from "react";
import { FilePlus2, LayoutTemplate, ListTree } from "lucide-react";
import { COURSE_LAYOUTS, countLayoutLessons } from "@atlas/contracts/courses/course-copy.contract";
import { dialogLabelClassName, fieldClassName } from "./create-course-dialog-shared";

/**
 * Where a new course starts (S3.9): an empty course, one of the ready-made
 * layouts (sections and empty lessons to fill in), or a copy of one of the
 * academy's templates.
 */

export type CourseStart =
  | { kind: "blank" }
  | { kind: "layout"; key: string }
  | { kind: "template"; id: string };

export type TemplateOption = { id: string; title: string };

type CreateCourseStartPickerProps = {
  value: CourseStart;
  onChange: (value: CourseStart) => void;
  templates: TemplateOption[] | null;
  disabled?: boolean;
};

const cardBaseClassName =
  "flex h-full w-full cursor-pointer flex-col gap-1 rounded-xl border px-4 py-3 text-left transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--admin-primary)]/40 has-[:disabled]:cursor-default has-[:disabled]:opacity-50";

function cardClassName(selected: boolean): string {
  return selected
    ? `${cardBaseClassName} border-[var(--admin-primary)] bg-[var(--admin-primary)]/5`
    : `${cardBaseClassName} border-[var(--admin-border)] bg-[var(--admin-surface)] hover:border-[var(--admin-primary)]/50`;
}

function StartCard({
  name,
  selected,
  disabled,
  onSelect,
  children,
}: {
  name: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <label className={cardClassName(selected)}>
      <input
        type="radio"
        name={name}
        className="sr-only"
        checked={selected}
        disabled={disabled}
        onChange={onSelect}
      />
      {children}
    </label>
  );
}

function lessonCount(count: number): string {
  return `${count} lesson${count === 1 ? "" : "s"}`;
}

export function CreateCourseStartPicker({
  value,
  onChange,
  templates,
  disabled = false,
}: CreateCourseStartPickerProps) {
  const groupId = useId();
  const templateSelectId = useId();
  const hasTemplates = (templates?.length ?? 0) > 0;
  const selectedLayout =
    value.kind === "layout" ? COURSE_LAYOUTS.find((layout) => layout.key === value.key) : null;

  return (
    <div>
      <p id={groupId} className={dialogLabelClassName}>
        Start from
      </p>
      <div
        role="radiogroup"
        aria-labelledby={groupId}
        className={`grid gap-3 sm:grid-cols-2 ${hasTemplates ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}
      >
        <StartCard
          name={groupId}
          selected={value.kind === "blank"}
          disabled={disabled}
          onSelect={() => {
            onChange({ kind: "blank" });
          }}
        >
          <span className="flex items-center gap-2 text-sm font-semibold text-[var(--admin-on-surface)]">
            <FilePlus2 className="h-4 w-4 text-[var(--admin-primary)]" aria-hidden="true" />
            Blank
          </span>
          <span className="text-xs leading-snug text-[var(--admin-on-surface-variant)]">
            An empty course. Add sections and lessons yourself.
          </span>
        </StartCard>

        {COURSE_LAYOUTS.map((layout) => {
          const selected = value.kind === "layout" && value.key === layout.key;
          return (
            <StartCard
              key={layout.key}
              name={groupId}
              selected={selected}
              disabled={disabled}
              onSelect={() => {
                onChange({ kind: "layout", key: layout.key });
              }}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-[var(--admin-on-surface)]">
                <ListTree className="h-4 w-4 text-[var(--admin-primary)]" aria-hidden="true" />
                {layout.title}
              </span>
              <span className="text-xs font-medium text-[var(--admin-on-surface-variant)]">
                {layout.sections.length} sections · {lessonCount(countLayoutLessons(layout))}
              </span>
              <span className="text-xs leading-snug text-[var(--admin-on-surface-variant)]">
                {layout.description}
              </span>
            </StartCard>
          );
        })}

        {hasTemplates ? (
          <StartCard
            name={groupId}
            selected={value.kind === "template"}
            disabled={disabled}
            onSelect={() => {
              if (value.kind !== "template" && templates?.[0]) {
                onChange({ kind: "template", id: templates[0].id });
              }
            }}
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-[var(--admin-on-surface)]">
              <LayoutTemplate className="h-4 w-4 text-[var(--admin-primary)]" aria-hidden="true" />
              Template
            </span>
            <span className="text-xs font-medium text-[var(--admin-on-surface-variant)]">
              {templates?.length === 1 ? "1 template" : `${templates?.length ?? 0} templates`}
            </span>
            <span className="text-xs leading-snug text-[var(--admin-on-surface-variant)]">
              A copy of one of your academy&apos;s templates, lessons and files included.
            </span>
          </StartCard>
        ) : null}
      </div>

      {selectedLayout ? (
        <p className="mt-3 text-sm text-[var(--admin-on-surface-variant)]">
          Adds {selectedLayout.sections.map((section) => section.title).join(", ")}. Each lesson
          starts empty; fill them in or delete the ones you don&apos;t need before you submit the
          course.
        </p>
      ) : null}

      {value.kind === "template" ? (
        <div className="mt-3">
          <label htmlFor={templateSelectId} className={dialogLabelClassName}>
            Template
          </label>
          <select
            id={templateSelectId}
            className={fieldClassName}
            value={value.id}
            disabled={disabled || templates === null}
            onChange={(event) => {
              onChange({ kind: "template", id: event.target.value });
            }}
          >
            {(templates ?? []).map((template) => (
              <option key={template.id} value={template.id}>
                {template.title}
              </option>
            ))}
          </select>
          <p className="mt-2 text-sm text-[var(--admin-on-surface-variant)]">
            The new course gets its own copy of the sections, lessons, files and quizzes, all as
            drafts. Live classes keep the template&apos;s dates, so change them in each class.
          </p>
        </div>
      ) : null}
    </div>
  );
}
