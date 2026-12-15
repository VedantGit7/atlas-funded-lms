"use client";

import { Award, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import { searchPublishedCourses, searchRecipients } from "../issue-certificate-search";
import { CertificateSearchField, type CertificateSearchOption } from "./CertificateSearchField";
import { CertificateSelectField } from "./CertificateSelectField";
import {
  errorBannerClassName,
  outlineButtonClassName,
  primaryButtonClassName,
} from "./certificate-template-admin-shared";

type IssueCertificateDialogProps = {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  templates: Array<{ id: string; name: string }>;
};

export function IssueCertificateDialog({
  open,
  onClose,
  onSuccess,
  templates,
}: IssueCertificateDialogProps) {
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  // Nobody is picked to begin with: a certificate can't be taken back quietly.
  const [recipient, setRecipient] = useState<CertificateSearchOption | null>(null);
  const [course, setCourse] = useState<CertificateSearchOption | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previouslyFocused.current = document.activeElement as HTMLElement | null;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }

    document.addEventListener("keydown", onKeyDown, true);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = overflow;
      previouslyFocused.current?.focus();
    };
  }, [onClose, open]);

  if (!open) return null;

  async function submit() {
    setMessage(null);
    setRequestId(null);

    if (!recipient || !course) return;

    setBusy(true);
    try {
      await clientApi.post(
        "/api/v1/certificates/issue",
        {
          templateId,
          recipientMembershipId: recipient.id,
          source: { type: "course", id: course.id },
        },
        "issue-certificate",
      );
      setRecipient(null);
      setCourse(null);
      onSuccess();
      onClose();
    } catch (caught) {
      if (caught instanceof ClientApiError) {
        setMessage(caught.message);
        setRequestId(caught.requestId);
      } else {
        setMessage("The certificate couldn't be issued. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-theme fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className="absolute inset-0 bg-[var(--admin-scrim)] backdrop-blur-sm motion-safe:animate-[admin-fade-in_0.15s_ease-out]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-2xl motion-safe:animate-[admin-dialog-in_0.2s_cubic-bezier(0.16,1,0.3,1)]"
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <div className="flex items-center justify-between border-b border-[var(--admin-border)] px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-primary-container)]">
              <Award
                className="h-4 w-4 text-[var(--admin-on-primary-container)]"
                aria-hidden="true"
              />
            </div>
            <h2 id={titleId} className="text-lg font-bold text-[var(--admin-on-surface)]">
              Issue certificate
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-surface-high)]"
            onClick={onClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 py-5">
          <CertificateSelectField
            label="Template"
            value={templateId}
            onChange={setTemplateId}
            portalZIndex={130}
            placeholder="No published designs yet"
            options={templates.map((template) => ({ value: template.id, label: template.name }))}
          />

          <CertificateSearchField
            label="Learner"
            placeholder="Search by name or email"
            emptyMessage="This academy has no active members yet."
            errorMessage="Learners couldn't be loaded."
            value={recipient}
            onChange={(option) => {
              setRecipient(option);
              setMessage(null);
            }}
            search={searchRecipients}
          />

          <CertificateSearchField
            label="Course"
            placeholder="Search published courses"
            emptyMessage="There are no published courses yet. Publish one first."
            errorMessage="Courses couldn't be loaded."
            value={course}
            onChange={(option) => {
              setCourse(option);
              setMessage(null);
            }}
            search={searchPublishedCourses}
          />

          {message ? (
            <div className={errorBannerClassName}>
              <p>{message}</p>
              {requestId ? (
                <p className="mt-1 text-xs opacity-70">Request ID: {requestId}</p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--admin-border)] px-6 py-4">
          <button
            type="button"
            className={outlineButtonClassName}
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className={primaryButtonClassName}
            disabled={busy || !templateId || !recipient || !course}
            onClick={() => void submit()}
          >
            {busy ? "Issuing…" : "Issue certificate"}
          </button>
        </div>
      </div>
    </div>
  );
}
