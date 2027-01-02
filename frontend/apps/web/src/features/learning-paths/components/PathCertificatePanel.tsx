"use client";

import { useEffect, useState } from "react";
import { Award, Loader2 } from "lucide-react";
import type { z } from "zod";
import type { certificateTemplateDtoSchema } from "@atlas/contracts/certificates/certificate.dto";
import { clientApi } from "../../../lib/client-api";
import {
  formatLearningPathApiError,
  updateLearningPath,
} from "@/modules/learning-paths/learning-path.api-client";
import { inputClass, labelClass, panelClassName } from "../learning-path-studio-shared";

type CertificateTemplate = z.infer<typeof certificateTemplateDtoSchema>;

export type PathCertificateSettings = {
  enabled: boolean;
  templateId: string | null;
  validityDays: number | null;
};

/**
 * The master certificate (competitor plan #14): a certificate for finishing
 * every step of this path, given on top of each course's own certificate.
 */
export function PathCertificatePanel({
  pathId,
  initial,
  editable,
  onSaved,
}: {
  pathId: string;
  initial: PathCertificateSettings;
  editable: boolean;
  onSaved: () => void;
}) {
  const [settings, setSettings] = useState(initial);
  const [templates, setTemplates] = useState<CertificateTemplate[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = JSON.stringify(settings) !== JSON.stringify(initial);

  useEffect(() => {
    let cancelled = false;
    void clientApi
      .get<{ data: CertificateTemplate[] }>("/api/v1/certificate-templates")
      .then((response) => {
        if (!cancelled) {
          setTemplates(response.data.filter((template) => template.status === "PUBLISHED"));
        }
      })
      .catch(() => {
        if (!cancelled) setTemplates([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await updateLearningPath(pathId, { certificate: settings });
      onSaved();
    } catch (saveError) {
      setError(formatLearningPathApiError(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="path-certificate-heading" className={`${panelClassName} p-4`}>
      <div className="mb-3 flex items-center gap-2">
        <Award className="h-4 w-4 text-[var(--admin-primary)]" aria-hidden="true" />
        <h2
          id="path-certificate-heading"
          className="text-sm font-semibold text-[var(--admin-on-surface)]"
        >
          Path certificate
        </h2>
      </div>
      <label className="flex items-start gap-2.5 text-sm text-[var(--admin-on-surface)]">
        <input
          type="checkbox"
          checked={settings.enabled}
          disabled={!editable}
          onChange={(event) => {
            setSettings((current) => ({ ...current, enabled: event.target.checked }));
          }}
          className="mt-0.5 h-4 w-4 accent-[var(--admin-primary)]"
        />
        <span>
          Give a certificate for finishing the whole path
          <span className="mt-0.5 block text-xs text-[var(--admin-on-surface-variant)]">
            On top of each course&apos;s own. It shows the learner&apos;s average test score where
            the design has a Score field.
          </span>
        </span>
      </label>

      {settings.enabled ? (
        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="path-certificate-template" className={labelClass}>
              Design
            </label>
            <select
              id="path-certificate-template"
              className={inputClass}
              disabled={!editable || templates === null}
              value={settings.templateId ?? ""}
              onChange={(event) => {
                setSettings((current) => ({ ...current, templateId: event.target.value || null }));
              }}
            >
              <option value="">
                {templates === null ? "Loading designs…" : "The academy's default design"}
              </option>
              {(templates ?? []).map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="path-certificate-validity" className={labelClass}>
              Valid for (days, optional)
            </label>
            <input
              id="path-certificate-validity"
              type="number"
              min={1}
              max={3650}
              className={`${inputClass} tabular-nums`}
              disabled={!editable}
              placeholder="Never ends"
              value={settings.validityDays ?? ""}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                setSettings((current) => ({
                  ...current,
                  validityDays: Number.isInteger(value) && value > 0 ? value : null,
                }));
              }}
            />
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-xs text-[var(--admin-danger)]">
          {error}
        </p>
      ) : null}
      {!editable ? (
        <p className="mt-3 text-xs text-[var(--admin-on-surface-variant)]">
          Move the path back to draft to change this.
        </p>
      ) : changed ? (
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--admin-primary)] px-3 py-2 text-sm font-semibold text-[var(--admin-on-primary)] hover:opacity-90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Save certificate
        </button>
      ) : null}
    </section>
  );
}
