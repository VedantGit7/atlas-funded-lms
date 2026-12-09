"use client";

import { useEffect, useId, useState } from "react";
import { ClientApiError, clientApi, toast } from "../../../lib/client-api";
import { ToggleSwitch } from "../../admin/grow/affiliates-admin-shared";

type Settings = { reviewBeforePublishing: boolean };

const SETTINGS_PATH = "/api/v1/courses/publish-settings";

/**
 * The academy's choice of whether courses are reviewed before they go live
 * (QA S2.2, owner decision D11: off by default). Off: Publish in Studio puts a
 * course live. On: Publish sends the course to this queue first.
 */
export function ReviewBeforePublishingSetting() {
  const titleId = useId();
  const descriptionId = useId();
  const [value, setValue] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    clientApi
      .get<{ data: Settings }>(SETTINGS_PATH)
      .then((response) => {
        if (!cancelled) setValue(response.data.reviewBeforePublishing);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof ClientApiError
              ? loadError.message
              : "The publishing setting didn't load. Refresh to try again.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function change(next: boolean) {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const response = await clientApi.put<{ data: Settings }>(
        SETTINGS_PATH,
        { reviewBeforePublishing: next },
        "course-publish-settings",
        { silent: true },
      );
      setValue(response.data.reviewBeforePublishing);
      toast.success(
        response.data.reviewBeforePublishing
          ? "Review is on. Courses go live once someone approves them."
          : "Review is off. Publish puts courses live straight away.",
      );
    } catch (saveError) {
      setError(
        saveError instanceof ClientApiError
          ? saveError.message
          : "The setting wasn't saved. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className="mb-4 flex flex-wrap items-start gap-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] px-4 py-4 sm:px-5"
    >
      <div className="min-w-0 flex-1">
        <h2 id={titleId} className="text-sm font-semibold text-[var(--admin-on-surface)]">
          Review courses before they go live
        </h2>
        <p
          id={descriptionId}
          className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--admin-on-surface-variant)]"
        >
          {value === null && !error
            ? "Loading…"
            : value
              ? "On: Publish in Studio sends a course here, and it goes live once someone approves it."
              : "Off: Publish in Studio puts a course live straight away. Turn this on to approve courses here first."}
        </p>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-[var(--admin-danger)]">
            {error}
          </p>
        ) : null}
      </div>
      <ToggleSwitch
        checked={value === true}
        disabled={value === null || saving}
        ariaLabel="Review courses before they go live"
        onChange={(next) => {
          void change(next);
        }}
      />
    </section>
  );
}
