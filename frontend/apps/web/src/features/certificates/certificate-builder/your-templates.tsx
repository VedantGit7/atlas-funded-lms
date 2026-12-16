"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { CertificateDesignDocument } from "@atlas/contracts/certificates/certificate-design-document";
import { StudioDocPreview } from "./studio-doc-preview";
import { duplicateTemplateDesign, isDesignDocument, listTemplates } from "./studio-template-api";

type Template = Awaited<ReturnType<typeof listTemplates>>[number];

/** How many show before "Show all". */
const FIRST = 4;

const STATUS_LABELS: Record<string, string> = {
  PUBLISHED: "Published",
  REVIEW: "In review",
  DRAFT: "Draft",
};

/** The academy's own designs, imported or made in the designer, newest first. */
export function YourTemplates({
  search,
  onOpen,
}: {
  search: string;
  onOpen: (id: string) => void;
}) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void listTemplates()
      .then((list) => {
        if (!current) return;
        setTemplates(
          list
            .filter(
              (template) =>
                template.status !== "ARCHIVED" && isDesignDocument(template.templateJson),
            )
            .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
        );
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, []);

  const openCopy = async (template: Template) => {
    setBusyId(template.id);
    try {
      onOpen((await duplicateTemplateDesign(template)).data.id);
    } catch {
      // The API client has already said what went wrong.
      setBusyId(null);
    }
  };

  const query = search.trim().toLowerCase();
  const matching = templates.filter((template) => template.name.toLowerCase().includes(query));
  const visible = showAll || query ? matching : matching.slice(0, FIRST);

  if (failed) {
    return (
      <p role="alert" className="cert-tpl__own cert-tpl__subtitle">
        Your own templates couldn&apos;t be loaded. Reload the page to try again.
      </p>
    );
  }
  if (visible.length === 0) return null;

  return (
    <section className="cert-tpl__own" aria-labelledby="your-templates">
      <h3 id="your-templates" className="cert-tpl__section-title">
        Your templates
      </h3>
      <div className="cert-tpl__grid">
        {visible.map((template) => {
          // Published designs are locked, so they are used through a copy.
          const locked = template.status === "PUBLISHED";
          const use = () => {
            if (busyId) return;
            if (locked) void openCopy(template);
            else onOpen(template.id);
          };
          return (
            <article key={template.id} className="cert-tpl__card">
              <div className="cert-tpl__artifact" onClick={use}>
                <div className="cert-tpl__preview">
                  <StudioDocPreview document={template.templateJson as CertificateDesignDocument} />
                </div>
                <div className="cert-tpl__overlay">
                  <button
                    type="button"
                    className="cert-tpl__use-btn"
                    disabled={busyId !== null}
                    aria-label={`${locked ? "Use a copy of" : "Open"} ${template.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      use();
                    }}
                  >
                    {busyId === template.id ? "Copying…" : locked ? "Use a copy" : "Open"}
                  </button>
                </div>
              </div>
              <div className="cert-tpl__meta">
                <div className="cert-tpl__meta-row">
                  <h4 className="cert-tpl__meta-name">{template.name}</h4>
                  <span className="cert-tpl__meta-usage">
                    {STATUS_LABELS[template.status] ?? template.status}
                  </span>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {!showAll && !query && matching.length > FIRST ? (
        <button
          type="button"
          className="cert-tpl__load-more-btn cert-tpl__own-more"
          onClick={() => {
            setShowAll(true);
          }}
        >
          Show all {matching.length}
          <ChevronDown size={18} strokeWidth={2} aria-hidden />
        </button>
      ) : null}
    </section>
  );
}
