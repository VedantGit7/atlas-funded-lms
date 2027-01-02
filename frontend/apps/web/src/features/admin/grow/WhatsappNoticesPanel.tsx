"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type {
  WhatsappNoticeSettingDto,
  WhatsappNoticeSettingsResponse,
} from "@atlas/contracts/whatsapp/whatsapp-notices.schemas";
import { ClientApiError, clientApi, toast } from "../../../lib/client-api";
import { RoleToggle } from "../../studio/courses/admin-form-dropdown-shared";
import { generalSettingsBackLinkClassName } from "../general-settings/general-settings-shared";
import {
  managePageDescClassName,
  managePageTitleClassName,
  managePrimaryButtonClassName,
  manageStatusChipClassName,
} from "../manage/manage-ui-shared";
import { WHATSAPP_LIST_HREF, WHATSAPP_TEMPLATES_HREF } from "./whatsapp-shared";

type Settings = WhatsappNoticeSettingsResponse["data"];
type Template = Settings["templates"][number];

const FIELD_CLASS =
  "w-full rounded-lg border border-[var(--admin-outline)] bg-[var(--admin-surface)] px-3 py-2.5 text-sm text-[var(--admin-on-surface)] outline-none transition-[border-color,box-shadow] focus:border-[var(--admin-primary)] focus:ring-2 focus:ring-[var(--admin-primary)]/30 disabled:opacity-60";

const LABEL_CLASS = "mb-1.5 block text-sm font-medium text-[var(--admin-on-surface)]";

/** The template text with each {{n}} shown as the chosen value's sample. */
function previewText(template: Template | null, notice: WhatsappNoticeSettingDto, keys: string[]) {
  if (!template) return null;
  const samples = new Map(notice.fields.map((field) => [field.key, field.sample]));
  return template.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (whole, number: string) => {
    const key = keys[Number(number) - 1];
    return key ? (samples.get(key) ?? whole) : whole;
  });
}

function NoticeCard({
  notice,
  templates,
  connected,
  onSaved,
}: {
  notice: WhatsappNoticeSettingDto;
  templates: Template[];
  connected: boolean;
  onSaved: (next: WhatsappNoticeSettingDto) => void;
}) {
  const [enabled, setEnabled] = useState(notice.enabled);
  const [templateId, setTemplateId] = useState(notice.templateId ?? "");
  const [fieldKeys, setFieldKeys] = useState<string[]>(notice.fieldKeys);
  const [busy, setBusy] = useState(false);

  const template = templates.find((row) => row.id === templateId) ?? null;
  const count = template?.fieldCount ?? 0;
  const keys = Array.from({ length: count }, (_, index) => fieldKeys[index] ?? "");
  const dirty =
    enabled !== notice.enabled ||
    templateId !== (notice.templateId ?? "") ||
    JSON.stringify(keys) !== JSON.stringify(notice.fieldKeys);
  const preview = previewText(template, notice, keys);
  const headingId = `whatsapp-notice-${notice.key.replace(/\W/g, "-")}`;

  async function save() {
    if (enabled && !template) {
      toast.error("Choose a template before turning this on.");
      return;
    }
    if (keys.some((key) => !key)) {
      toast.error("Choose a value for each fill-in field.");
      return;
    }
    setBusy(true);
    try {
      const response = await clientApi.put<{ data: WhatsappNoticeSettingDto }>(
        `/api/v1/marketing/whatsapp/notices/${encodeURIComponent(notice.key)}`,
        { enabled, templateId: template ? template.id : null, fieldKeys: keys },
        "whatsapp-notice-setting-update",
      );
      onSaved(response.data);
      toast.success(enabled ? "WhatsApp copy turned on." : "Saved.");
    } catch (caught) {
      toast.error(caught instanceof ClientApiError ? caught.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id={headingId} className="text-base font-bold text-[var(--admin-on-surface)]">
            {notice.name}
          </h2>
          <p className="max-w-xl text-sm text-[var(--admin-on-surface-variant)]">
            {notice.description}
          </p>
        </div>
        {notice.enabled ? (
          <span className={manageStatusChipClassName(notice.problem ? "danger" : "success")}>
            {notice.problem ? "Not sending" : "Sending"}
          </span>
        ) : (
          <span className={manageStatusChipClassName("neutral")}>Off</span>
        )}
      </div>

      {notice.enabled && notice.problem ? (
        <p role="status" className="text-sm font-medium text-[var(--admin-danger)]">
          {notice.problem}
        </p>
      ) : null}

      <div className="max-w-md">
        <RoleToggle
          label="Also send by WhatsApp"
          checked={enabled}
          disabled={busy || (!connected && !enabled)}
          onChange={setEnabled}
        />
      </div>

      <label className="block max-w-md">
        <span className={LABEL_CLASS}>Template</span>
        <select
          value={templateId}
          disabled={busy}
          onChange={(event) => {
            setTemplateId(event.target.value);
            setFieldKeys([]);
          }}
          className={FIELD_CLASS}
        >
          <option value="">Choose an approved template</option>
          {templates.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name} ({row.language})
            </option>
          ))}
        </select>
      </label>

      {count > 0 ? (
        <fieldset className="max-w-md space-y-3">
          <legend className={LABEL_CLASS}>What fills each field</legend>
          {keys.map((value, index) => (
            <label key={index} className="flex items-center gap-3">
              <span className="w-12 shrink-0 font-mono text-sm text-[var(--admin-on-surface-variant)]">
                {`{{${String(index + 1)}}}`}
              </span>
              <select
                value={value}
                disabled={busy}
                aria-label={`Value for field ${String(index + 1)}`}
                onChange={(event) => {
                  const next = [...keys];
                  next[index] = event.target.value;
                  setFieldKeys(next);
                }}
                className={FIELD_CLASS}
              >
                <option value="">Choose a value</option>
                {notice.fields.map((field) => (
                  <option key={field.key} value={field.key}>
                    {field.description.replace(/\.$/, "")} (e.g. {field.sample})
                  </option>
                ))}
              </select>
            </label>
          ))}
        </fieldset>
      ) : template ? (
        <p className="text-sm text-[var(--admin-on-surface-variant)]">
          This template has no fill-in fields, so every learner gets the same words.
        </p>
      ) : null}

      {preview ? (
        <div className="max-w-md">
          <p className={LABEL_CLASS}>What a learner reads</p>
          <p className="whitespace-pre-wrap rounded-lg bg-[var(--admin-surface-high)] px-4 py-3 text-sm text-[var(--admin-on-surface)]">
            {preview}
          </p>
        </div>
      ) : null}

      <button
        type="button"
        disabled={busy || !dirty}
        className={managePrimaryButtonClassName}
        onClick={() => {
          void save();
        }}
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </section>
  );
}

export function WhatsappNoticesPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await clientApi.get<WhatsappNoticeSettingsResponse>(
        "/api/v1/marketing/whatsapp/notices",
      );
      setSettings(response.data);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "Could not load the settings.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <Link href={WHATSAPP_LIST_HREF} prefetch={false} className={generalSettingsBackLinkClassName}>
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Back to WhatsApp
      </Link>

      <header className="space-y-2">
        <h1 className={managePageTitleClassName}>WhatsApp notices</h1>
        <p className={`${managePageDescClassName} max-w-2xl`}>
          Send a WhatsApp copy of a learner notice, as well as the inbox notice and email. It goes
          only to learners who agreed to WhatsApp messages in their notification settings.
        </p>
      </header>

      {error ? (
        <p role="alert" className="text-sm text-[var(--admin-danger)]">
          {error}
        </p>
      ) : !settings ? (
        <p className="py-12 text-center text-sm text-[var(--admin-on-surface-variant)]">Loading…</p>
      ) : (
        <>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
            <div className="flex gap-2">
              <dt className="text-[var(--admin-on-surface-variant)]">WhatsApp</dt>
              <dd className="font-medium text-[var(--admin-on-surface)]">
                {settings.connected ? "Connected" : "Not connected"}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-[var(--admin-on-surface-variant)]">Learners who agreed</dt>
              <dd className="font-medium text-[var(--admin-on-surface)]">
                {settings.optedInCount}
              </dd>
            </div>
          </dl>

          {!settings.connected ? (
            <p className="rounded-lg bg-[var(--admin-surface-high)] px-4 py-3 text-sm text-[var(--admin-on-surface)]">
              Connect WhatsApp on the{" "}
              <Link href={WHATSAPP_LIST_HREF} prefetch={false} className="font-medium underline">
                WhatsApp page
              </Link>{" "}
              before turning notices on.
            </p>
          ) : settings.templates.length === 0 ? (
            <p className="rounded-lg bg-[var(--admin-surface-high)] px-4 py-3 text-sm text-[var(--admin-on-surface)]">
              No approved templates yet.{" "}
              <Link
                href={WHATSAPP_TEMPLATES_HREF}
                prefetch={false}
                className="font-medium underline"
              >
                Create a Utility template
              </Link>{" "}
              with fill-in fields such as {"{{1}}"} for the reward code, and wait for Meta to
              approve it.
            </p>
          ) : null}

          <div className="space-y-4">
            {settings.notices.map((notice) => (
              <NoticeCard
                key={`${notice.key}:${notice.updatedAt ?? ""}`}
                notice={notice}
                templates={settings.templates}
                connected={settings.connected}
                onSaved={(next) => {
                  setSettings((current) =>
                    current
                      ? {
                          ...current,
                          notices: current.notices.map((row) =>
                            row.key === next.key ? next : row,
                          ),
                        }
                      : current,
                  );
                }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
