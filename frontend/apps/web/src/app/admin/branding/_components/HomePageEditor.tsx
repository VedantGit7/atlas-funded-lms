"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ExternalLink,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  UpdateHomePageRequestSchema,
  type HomePageView,
} from "@atlas/contracts/domain-branding/schemas/home-page";
import { ClientApiError, clientApi } from "../../../../lib/client-api";
import { ToggleSwitch } from "../../../../features/admin/grow/affiliates-admin-shared";
import {
  builtInHomePage,
  type ResolvedFeatureSection,
} from "../../../../features/public/components/landing/home-page-content";
import { BrandingAnimatedCollapsible } from "./branding-admin-shared";
import {
  SECTION_LABELS,
  describeIssue,
  toForm,
  toPayload,
  type Form,
  type SectionKey,
} from "./home-page-form";

/**
 * Admin › Branding › Home Page: every word on the public home page, section by
 * section. Fields open filled with what visitors see now. Words left as they
 * are, or emptied, are saved as "built-in", so they keep following the
 * academy's setup (for example a diagnostic being published later).
 */

const fieldClass =
  "w-full rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] px-3.5 py-2.5 text-sm text-[var(--admin-on-surface)] outline-none transition-all placeholder:text-[var(--admin-on-surface-variant)] focus:border-[var(--admin-primary)] focus:ring-2 focus:ring-[var(--admin-primary)]/30";

const smallButtonClass =
  "inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-on-surface)] disabled:cursor-not-allowed disabled:opacity-40";

/* ------------------------------------------------------------------------ */
/* Editor                                                                    */
/* ------------------------------------------------------------------------ */

export function HomePageEditor({ initial }: { initial: HomePageView }) {
  const router = useRouter();
  const builtIn = useMemo(
    () => builtInHomePage(initial.diagnosticAvailable),
    [initial.diagnosticAvailable],
  );
  const [form, setForm] = useState<Form>(() => toForm(initial.content, builtIn));
  const [savedJson, setSavedJson] = useState(() =>
    JSON.stringify(toPayload(toForm(initial.content, builtIn), builtIn)),
  );
  const [open, setOpen] = useState<keyof Form | null>("hero");
  const [busy, setBusy] = useState<null | "save" | "publish">(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const payload = useMemo(() => toPayload(form, builtIn), [form, builtIn]);
  const dirty = JSON.stringify(payload) !== savedJson;

  function update<K extends keyof Form>(key: K, next: Partial<Form[K]>) {
    setForm((current) => ({ ...current, [key]: { ...current[key], ...next } }));
    setStatus(null);
  }

  function resetSection(key: SectionKey) {
    setForm((current) => ({
      ...current,
      [key]: { ...builtIn[key], visible: current[key].visible },
    }));
    setStatus(null);
  }

  function validate(): boolean {
    const parsed = UpdateHomePageRequestSchema.safeParse(payload);
    if (parsed.success) return true;
    const issue = parsed.error.issues[0];
    setError(issue ? describeIssue(issue.path, issue.message) : "Some fields need attention.");
    const section = issue?.path[0];
    if (typeof section === "string" && section in form) setOpen(section as keyof Form);
    return false;
  }

  async function save(): Promise<boolean> {
    setError(null);
    if (!validate()) return false;
    try {
      await clientApi.put<{ data: HomePageView }>(
        "/api/v1/branding/home-page",
        payload,
        "home-page-update",
      );
      setSavedJson(JSON.stringify(payload));
      return true;
    } catch (caught) {
      setError(
        caught instanceof ClientApiError
          ? caught.message
          : "Could not save your changes. Please try again.",
      );
      return false;
    }
  }

  async function onSave() {
    setBusy("save");
    setStatus(null);
    const ok = await save();
    setBusy(null);
    if (ok) setStatus("Saved as a draft. Publish to show it on the home page.");
  }

  async function onPublish() {
    setBusy("publish");
    setStatus(null);
    try {
      const ok = await save();
      if (!ok) return;
      await clientApi.post("/api/v1/branding/publish", null, "branding-publish");
      setStatus("Published. Visitors see the new words within a minute.");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ClientApiError ? caught.message : "Could not publish. Please try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  const sectionProps = (key: keyof Form, description: string) => ({
    title: SECTION_LABELS[key],
    description,
    open: open === key,
    onToggleOpen: () => {
      setOpen((current) => (current === key ? null : key));
    },
  });

  const toggleProps = (key: SectionKey) => ({
    visible: form[key].visible,
    onVisibleChange: (visible: boolean) => {
      update(key, { visible });
    },
    onReset: () => {
      resetSection(key);
    },
  });

  return (
    <div className="mx-auto max-w-3xl pb-28">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs">
        <Link
          href="/admin/branding"
          prefetch={false}
          className="text-[var(--admin-primary)] transition-colors hover:opacity-80"
        >
          Branding
        </Link>
        <span className="text-[var(--admin-on-surface-variant)]" aria-hidden="true">
          /
        </span>
        <span className="text-[var(--admin-on-surface-variant)]">Home Page</span>
      </nav>

      <header className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--admin-border)] pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--admin-on-surface)] sm:text-3xl">
            Home Page
          </h1>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-[var(--admin-on-surface-variant)]">
            Change the words on your public home page and choose which sections show. Empty a field
            to go back to the built-in words.
          </p>
        </div>
        <a
          href="/"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--admin-primary)] transition-opacity hover:opacity-80"
        >
          View home page
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </header>

      <BrandingAnimatedCollapsible open={Boolean(status)} id="home-page-status">
        {status ? (
          <p
            role="status"
            className="rounded-lg border border-[var(--admin-success)]/30 bg-[var(--admin-success)]/10 px-4 py-3 text-sm text-[var(--admin-success)]"
          >
            {status}
          </p>
        ) : null}
      </BrandingAnimatedCollapsible>

      <BrandingAnimatedCollapsible open={Boolean(error)} id="home-page-error" noTopMargin={!status}>
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-[var(--admin-danger)]/30 bg-[var(--admin-danger)]/10 px-4 py-3 text-sm text-[var(--admin-danger)]"
          >
            {error}
          </p>
        ) : null}
      </BrandingAnimatedCollapsible>

      <div className="mt-8 space-y-4">
        {/* Notice bar */}
        <SectionCard
          {...sectionProps(
            "noticeBar",
            "A thin line above the header on every public page, for example that trading here is simulated.",
          )}
          {...toggleProps("noticeBar")}
          shownOn="on every public page"
        >
          <TextField
            id="notice-text"
            label="Text"
            value={form.noticeBar.text}
            max={200}
            onChange={(text) => {
              update("noticeBar", { text });
            }}
          />
          <LinkFields
            id="notice-link"
            label="Link after the text (optional)"
            textLabel="Link text"
            textMax={40}
            text={form.noticeBar.linkLabel}
            href={form.noticeBar.linkHref}
            onText={(linkLabel) => {
              update("noticeBar", { linkLabel });
            }}
            onHref={(linkHref) => {
              update("noticeBar", { linkHref });
            }}
          />
        </SectionCard>

        {/* WhatsApp */}
        <SectionCard
          {...sectionProps(
            "whatsapp",
            "A Chat on WhatsApp button on course pages and free lessons, with the course named in the first message.",
          )}
          {...toggleProps("whatsapp")}
          shownOn="on course pages"
        >
          <TextField
            id="whatsapp-number"
            label="WhatsApp number"
            hint="With the country code, for example 919876543210. Spaces and + are fine."
            value={form.whatsapp.number}
            max={20}
            onChange={(number) => {
              update("whatsapp", { number });
            }}
          />
          <TextField
            id="whatsapp-message"
            label="First message, filled in for the visitor"
            value={form.whatsapp.message}
            max={200}
            onChange={(message) => {
              update("whatsapp", { message });
            }}
          />
        </SectionCard>

        {/* Hero */}
        <SectionCard
          {...sectionProps("hero", "The first thing visitors see: headline, buttons and badge.")}
          onReset={() => {
            setForm((current) => ({ ...current, hero: builtIn.hero }));
          }}
        >
          <TextField
            id="hero-badge"
            label="Badge above the headline"
            value={form.hero.badge}
            max={80}
            onChange={(badge) => {
              update("hero", { badge });
            }}
          />
          <TextField
            id="hero-headline"
            label="Headline"
            value={form.hero.headline}
            max={120}
            onChange={(headline) => {
              update("hero", { headline });
            }}
          />
          <TextField
            id="hero-accent"
            label="Second headline line"
            hint="Shown under the headline in your accent colour. Leave empty for a one-line headline."
            value={form.hero.headlineAccent}
            max={120}
            onChange={(headlineAccent) => {
              update("hero", { headlineAccent });
            }}
          />
          <TextField
            id="hero-subheadline"
            label="Text under the headline"
            multiline
            value={form.hero.subheadline}
            max={400}
            onChange={(subheadline) => {
              update("hero", { subheadline });
            }}
          />
          <LinkFields
            id="hero-primary"
            label="Main button"
            text={form.hero.primaryLabel}
            href={form.hero.primaryHref}
            onText={(primaryLabel) => {
              update("hero", { primaryLabel });
            }}
            onHref={(primaryHref) => {
              update("hero", { primaryHref });
            }}
          />
          <LinkFields
            id="hero-secondary"
            label="Second button"
            text={form.hero.secondaryLabel}
            href={form.hero.secondaryHref}
            onText={(secondaryLabel) => {
              update("hero", { secondaryLabel });
            }}
            onHref={(secondaryHref) => {
              update("hero", { secondaryHref });
            }}
          />
          <TextField
            id="hero-trust"
            label="Small line under the buttons"
            hint="Put two stars around words to show them in bold, like **4,200+** traders."
            value={form.hero.trustLine}
            max={160}
            onChange={(trustLine) => {
              update("hero", { trustLine });
            }}
          />
        </SectionCard>

        {/* Stats */}
        <SectionCard
          {...sectionProps("stats", "Up to four figures in a strip under the top of the page.")}
          {...toggleProps("stats")}
        >
          <ListEditor
            items={form.stats.items}
            max={4}
            itemName="Figure"
            newItem={() => ({ value: "", label: "" })}
            onChange={(items) => {
              update("stats", { items });
            }}
            render={(item, set, index) => (
              <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                <TextField
                  id={`stat-value-${index}`}
                  label="Figure"
                  value={item.value}
                  max={20}
                  onChange={(value) => {
                    set({ ...item, value });
                  }}
                />
                <TextField
                  id={`stat-label-${index}`}
                  label="What it counts"
                  value={item.label}
                  max={60}
                  onChange={(label) => {
                    set({ ...item, label });
                  }}
                />
              </div>
            )}
          />
        </SectionCard>

        {/* How it works */}
        <SectionCard
          {...sectionProps("howItWorks", "Numbered steps that explain how to get started.")}
          {...toggleProps("howItWorks")}
        >
          <HeadingFields
            id="how"
            value={form.howItWorks}
            onChange={(next) => {
              update("howItWorks", next);
            }}
          />
          <ListEditor
            items={form.howItWorks.steps}
            max={4}
            itemName="Step"
            newItem={() => ({ title: "", body: "", linkLabel: null, linkHref: null })}
            onChange={(steps) => {
              update("howItWorks", { steps });
            }}
            render={(step, set, index) => (
              <>
                <TextField
                  id={`step-title-${index}`}
                  label="Title"
                  value={step.title}
                  max={80}
                  onChange={(title) => {
                    set({ ...step, title });
                  }}
                />
                <TextField
                  id={`step-body-${index}`}
                  label="Text"
                  multiline
                  value={step.body}
                  max={400}
                  onChange={(body) => {
                    set({ ...step, body });
                  }}
                />
                <LinkFields
                  id={`step-link-${index}`}
                  label="Link (optional)"
                  text={step.linkLabel ?? ""}
                  href={step.linkHref ?? ""}
                  onText={(linkLabel) => {
                    set({ ...step, linkLabel });
                  }}
                  onHref={(linkHref) => {
                    set({ ...step, linkHref });
                  }}
                />
              </>
            )}
          />
        </SectionCard>

        {/* Diagnostic */}
        <SectionCard
          {...sectionProps(
            "diagnostic",
            initial.diagnosticAvailable
              ? "About your free diagnostic."
              : "About your free diagnostic. Hidden until you publish a diagnostic, even when on.",
          )}
          {...toggleProps("diagnostic")}
        >
          <FeatureSectionFields
            id="diagnostic"
            value={form.diagnostic}
            onChange={(next) => {
              update("diagnostic", next);
            }}
          />
        </SectionCard>

        {/* Tools */}
        <SectionCard
          {...sectionProps("tools", "About the free tools. The button opens the tools page.")}
          {...toggleProps("tools")}
        >
          <FeatureSectionFields
            id="tools"
            value={form.tools}
            onChange={(next) => {
              update("tools", next);
            }}
          />
        </SectionCard>

        {/* Pricing */}
        <SectionCard
          {...sectionProps(
            "pricing",
            "Plans side by side. Prices here are words only; checkout uses each course's real price.",
          )}
          {...toggleProps("pricing")}
        >
          <HeadingFields
            id="pricing"
            value={form.pricing}
            onChange={(next) => {
              update("pricing", next);
            }}
          />
          <ListEditor
            items={form.pricing.plans}
            max={4}
            itemName="Plan"
            newItem={() => ({
              name: "",
              price: "",
              period: null,
              note: null,
              buttonLabel: "",
              buttonHref: "/courses",
              highlighted: false,
              highlightLabel: null,
              features: [],
            })}
            onChange={(plans) => {
              update("pricing", { plans });
            }}
            render={(plan, set, index) => (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextField
                    id={`plan-name-${index}`}
                    label="Name"
                    value={plan.name}
                    max={40}
                    onChange={(name) => {
                      set({ ...plan, name });
                    }}
                  />
                  <TextField
                    id={`plan-price-${index}`}
                    label="Price"
                    value={plan.price}
                    max={20}
                    onChange={(price) => {
                      set({ ...plan, price });
                    }}
                  />
                  <TextField
                    id={`plan-period-${index}`}
                    label="After the price"
                    value={plan.period ?? ""}
                    max={30}
                    onChange={(period) => {
                      set({ ...plan, period });
                    }}
                  />
                </div>
                <TextField
                  id={`plan-note-${index}`}
                  label="Small line under the price"
                  value={plan.note ?? ""}
                  max={80}
                  onChange={(note) => {
                    set({ ...plan, note });
                  }}
                />
                <LinkFields
                  id={`plan-button-${index}`}
                  label="Button"
                  text={plan.buttonLabel}
                  href={plan.buttonHref}
                  onText={(buttonLabel) => {
                    set({ ...plan, buttonLabel });
                  }}
                  onHref={(buttonHref) => {
                    set({ ...plan, buttonHref });
                  }}
                />
                <div className="flex flex-wrap items-end gap-4">
                  <label className="flex items-center gap-3 pb-2.5 text-sm font-medium text-[var(--admin-on-surface)]">
                    <ToggleSwitch
                      checked={plan.highlighted}
                      ariaLabel={`Highlight plan ${index + 1}`}
                      onChange={(highlighted) => {
                        set({ ...plan, highlighted });
                      }}
                    />
                    Highlight this plan
                  </label>
                  {plan.highlighted ? (
                    <div className="min-w-[12rem] flex-1">
                      <TextField
                        id={`plan-highlight-${index}`}
                        label="Highlight label"
                        value={plan.highlightLabel ?? ""}
                        max={30}
                        onChange={(highlightLabel) => {
                          set({ ...plan, highlightLabel });
                        }}
                      />
                    </div>
                  ) : null}
                </div>
                <TextField
                  id={`plan-features-${index}`}
                  label="What's included"
                  hint="One item per line, up to 12."
                  multiline
                  rows={5}
                  value={plan.features.join("\n")}
                  max={1600}
                  onChange={(value) => {
                    set({ ...plan, features: value.split("\n").slice(0, 12) });
                  }}
                />
              </>
            )}
          />
        </SectionCard>

        {/* Testimonials */}
        <SectionCard
          {...sectionProps(
            "testimonials",
            "Quotes from real students. Only use words a student agreed you can share.",
          )}
          {...toggleProps("testimonials")}
        >
          <HeadingFields
            id="testimonials"
            value={form.testimonials}
            withIntro={false}
            onChange={(next) => {
              update("testimonials", next);
            }}
          />
          <ListEditor
            items={form.testimonials.items}
            max={6}
            itemName="Story"
            newItem={() => ({ quote: "", name: "", detail: null, badge: null })}
            onChange={(items) => {
              update("testimonials", { items });
            }}
            render={(item, set, index) => (
              <>
                <TextField
                  id={`story-quote-${index}`}
                  label="Quote"
                  multiline
                  value={item.quote}
                  max={500}
                  onChange={(quote) => {
                    set({ ...item, quote });
                  }}
                />
                <div className="grid gap-3 sm:grid-cols-3">
                  <TextField
                    id={`story-name-${index}`}
                    label="Name"
                    value={item.name}
                    max={60}
                    onChange={(name) => {
                      set({ ...item, name });
                    }}
                  />
                  <TextField
                    id={`story-detail-${index}`}
                    label="Result"
                    value={item.detail ?? ""}
                    max={80}
                    onChange={(detail) => {
                      set({ ...item, detail });
                    }}
                  />
                  <TextField
                    id={`story-badge-${index}`}
                    label="Tag (optional)"
                    value={item.badge ?? ""}
                    max={30}
                    onChange={(badge) => {
                      set({ ...item, badge });
                    }}
                  />
                </div>
              </>
            )}
          />
        </SectionCard>

        {/* Who it's for */}
        <SectionCard
          {...sectionProps("whoItsFor", "The kinds of learners the academy is for.")}
          {...toggleProps("whoItsFor")}
        >
          <HeadingFields
            id="who"
            value={form.whoItsFor}
            onChange={(next) => {
              update("whoItsFor", next);
            }}
          />
          <ListEditor
            items={form.whoItsFor.items}
            max={4}
            itemName="Group"
            newItem={() => ({ title: "", body: "" })}
            onChange={(items) => {
              update("whoItsFor", { items });
            }}
            render={(item, set, index) => (
              <TitleBodyFields id={`who-${index}`} value={item} bodyMax={300} onChange={set} />
            )}
          />
        </SectionCard>

        {/* FAQ */}
        <SectionCard
          {...sectionProps("faq", "Questions visitors can open to read the answer.")}
          {...toggleProps("faq")}
        >
          <HeadingFields
            id="faq"
            value={form.faq}
            withIntro={false}
            onChange={(next) => {
              update("faq", next);
            }}
          />
          <ListEditor
            items={form.faq.items}
            max={20}
            itemName="Question"
            newItem={() => ({ question: "", answer: "" })}
            onChange={(items) => {
              update("faq", { items });
            }}
            render={(item, set, index) => (
              <>
                <TextField
                  id={`faq-question-${index}`}
                  label="Question"
                  value={item.question}
                  max={200}
                  onChange={(question) => {
                    set({ ...item, question });
                  }}
                />
                <TextField
                  id={`faq-answer-${index}`}
                  label="Answer"
                  multiline
                  value={item.answer}
                  max={1200}
                  onChange={(answer) => {
                    set({ ...item, answer });
                  }}
                />
              </>
            )}
          />
        </SectionCard>

        {/* Final CTA */}
        <SectionCard
          {...sectionProps("finalCta", "The dark band at the bottom that asks visitors to start.")}
          {...toggleProps("finalCta")}
        >
          <TextField
            id="final-eyebrow"
            label="Small title"
            value={form.finalCta.eyebrow}
            max={40}
            onChange={(eyebrow) => {
              update("finalCta", { eyebrow });
            }}
          />
          <TextField
            id="final-heading"
            label="Heading"
            value={form.finalCta.heading}
            max={160}
            onChange={(heading) => {
              update("finalCta", { heading });
            }}
          />
          <TextField
            id="final-body"
            label="Text"
            multiline
            value={form.finalCta.body}
            max={400}
            onChange={(body) => {
              update("finalCta", { body });
            }}
          />
          <LinkFields
            id="final-button"
            label="Button"
            text={form.finalCta.buttonLabel}
            href={form.finalCta.buttonHref}
            onText={(buttonLabel) => {
              update("finalCta", { buttonLabel });
            }}
            onHref={(buttonHref) => {
              update("finalCta", { buttonHref });
            }}
          />
          <TextField
            id="final-note"
            label="Small line under the button"
            value={form.finalCta.note}
            max={120}
            onChange={(note) => {
              update("finalCta", { note });
            }}
          />
        </SectionCard>
      </div>

      <p className="mt-6 text-xs leading-relaxed text-[var(--admin-on-surface-variant)]">
        A link to the diagnostic leads to sign-up while no diagnostic is published. Publishing also
        publishes any other unpublished branding changes.
      </p>

      <footer className="admin-glass fixed inset-x-0 bottom-0 z-30 border-t border-[var(--admin-border)] px-4 py-4 motion-safe:animate-[admin-slide-up_0.35s_cubic-bezier(0.16,1,0.3,1)] md:px-8 lg:left-[280px]">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <span className="text-sm text-[var(--admin-on-surface-variant)]" aria-live="polite">
            {dirty ? "Unsaved changes" : "All changes saved"}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={busy !== null || !dirty}
              onClick={() => void onSave()}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--admin-border)] px-5 py-2.5 text-sm font-semibold text-[var(--admin-on-surface)] transition-colors hover:bg-[var(--admin-surface-high)] motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === "save" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Save draft
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void onPublish()}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--admin-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--admin-on-primary)] shadow-md transition-all hover:opacity-90 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === "publish" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Publish
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Pieces                                                                    */
/* ------------------------------------------------------------------------ */

function SectionCard({
  title,
  description,
  open,
  onToggleOpen,
  visible,
  onVisibleChange,
  onReset,
  shownOn = "on the home page",
  children,
}: {
  title: string;
  description: string;
  /** Where the switch shows the section, for its spoken label. */
  shownOn?: string;
  open: boolean;
  onToggleOpen: () => void;
  /** Sections that can be switched off; the top of the page always shows. */
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
  onReset: () => void;
  children: ReactNode;
}) {
  const bodyId = `home-section-${title.replace(/\W+/g, "-").toLowerCase()}`;
  const off = visible === false;
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-sm">
      <div className="flex items-center gap-3 px-5 py-4">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggleOpen}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]"
        >
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[var(--admin-on-surface-variant)] motion-safe:transition-transform motion-safe:duration-200 ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
          <span className="min-w-0">
            <span
              className={`block text-base font-semibold ${off ? "text-[var(--admin-on-surface-variant)]" : "text-[var(--admin-on-surface)]"}`}
            >
              {title}
              {off ? (
                <span className="ml-2 rounded-full bg-[var(--admin-surface-high)] px-2 py-0.5 text-[11px] font-semibold text-[var(--admin-on-surface-variant)]">
                  Hidden
                </span>
              ) : null}
            </span>
            <span className="mt-0.5 block text-sm text-[var(--admin-on-surface-variant)]">
              {description}
            </span>
          </span>
        </button>
        {onVisibleChange && visible !== undefined ? (
          <ToggleSwitch
            checked={visible}
            ariaLabel={`Show ${title} ${shownOn}`}
            onChange={onVisibleChange}
          />
        ) : null}
      </div>
      <BrandingAnimatedCollapsible open={open} id={bodyId} noTopMargin>
        {/* Closed sections keep their fields out of the Tab order. */}
        <div className="space-y-5 border-t border-[var(--admin-border)] px-5 py-5" inert={!open}>
          {children}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-on-surface)]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Use the built-in words
            </button>
          </div>
        </div>
      </BrandingAnimatedCollapsible>
    </section>
  );
}

export function TextField({
  id,
  label,
  value,
  max,
  hint,
  multiline = false,
  rows = 3,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  max: number;
  hint?: string;
  multiline?: boolean;
  rows?: number;
  onChange: (value: string) => void;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-[var(--admin-on-surface)]">
          {label}
        </label>
        <span className="text-xs tabular-nums text-[var(--admin-on-surface-variant)]">
          {value.length}/{max}
        </span>
      </div>
      {multiline ? (
        <textarea
          id={id}
          rows={rows}
          value={value}
          maxLength={max}
          aria-describedby={hintId}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={`${fieldClass} resize-y`}
        />
      ) : (
        <input
          id={id}
          value={value}
          maxLength={max}
          aria-describedby={hintId}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={fieldClass}
        />
      )}
      {hint ? (
        <p id={hintId} className="text-xs text-[var(--admin-on-surface-variant)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function LinkFields({
  id,
  label,
  textLabel = "Button text",
  textMax = 60,
  text,
  href,
  onText,
  onHref,
}: {
  id: string;
  label: string;
  textLabel?: string;
  textMax?: number;
  text: string;
  href: string;
  onText: (value: string) => void;
  onHref: (value: string) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-[var(--admin-on-surface)]">{label}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={`${id}-text`} className="text-xs text-[var(--admin-on-surface-variant)]">
            {textLabel}
          </label>
          <input
            id={`${id}-text`}
            value={text}
            maxLength={textMax}
            onChange={(event) => {
              onText(event.target.value);
            }}
            className={fieldClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-href`} className="text-xs text-[var(--admin-on-surface-variant)]">
            Goes to
          </label>
          <input
            id={`${id}-href`}
            value={href}
            maxLength={300}
            inputMode="url"
            onChange={(event) => {
              onHref(event.target.value);
            }}
            className={fieldClass}
          />
        </div>
      </div>
      <p className="text-xs text-[var(--admin-on-surface-variant)]">
        A page here such as /courses, a section such as #faq, or a full web address.
      </p>
    </fieldset>
  );
}

function HeadingFields<T extends { eyebrow: string; heading: string; intro?: string }>({
  id,
  value,
  withIntro = true,
  onChange,
}: {
  id: string;
  value: T;
  withIntro?: boolean;
  onChange: (next: Partial<T>) => void;
}) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <TextField
          id={`${id}-eyebrow`}
          label="Small title"
          value={value.eyebrow}
          max={40}
          onChange={(eyebrow) => {
            onChange({ eyebrow } as Partial<T>);
          }}
        />
        <TextField
          id={`${id}-heading`}
          label="Heading"
          value={value.heading}
          max={160}
          onChange={(heading) => {
            onChange({ heading } as Partial<T>);
          }}
        />
      </div>
      {withIntro && value.intro !== undefined ? (
        <TextField
          id={`${id}-intro`}
          label="Text under the heading"
          multiline
          value={value.intro}
          max={400}
          onChange={(intro) => {
            onChange({ intro } as Partial<T>);
          }}
        />
      ) : null}
    </>
  );
}

function TitleBodyFields({
  id,
  value,
  bodyMax,
  onChange,
}: {
  id: string;
  value: { title: string; body: string };
  bodyMax: number;
  onChange: (next: { title: string; body: string }) => void;
}) {
  return (
    <>
      <TextField
        id={`${id}-title`}
        label="Title"
        value={value.title}
        max={80}
        onChange={(title) => {
          onChange({ ...value, title });
        }}
      />
      <TextField
        id={`${id}-body`}
        label="Text"
        multiline
        value={value.body}
        max={bodyMax}
        onChange={(body) => {
          onChange({ ...value, body });
        }}
      />
    </>
  );
}

function FeatureSectionFields({
  id,
  value,
  onChange,
}: {
  id: string;
  value: ResolvedFeatureSection;
  onChange: (next: Partial<ResolvedFeatureSection>) => void;
}) {
  return (
    <>
      <TextField
        id={`${id}-badge`}
        label="Badge"
        value={value.badge}
        max={60}
        onChange={(badge) => {
          onChange({ badge });
        }}
      />
      <TextField
        id={`${id}-heading`}
        label="Heading"
        value={value.heading}
        max={160}
        onChange={(heading) => {
          onChange({ heading });
        }}
      />
      <TextField
        id={`${id}-body`}
        label="Text"
        multiline
        value={value.body}
        max={500}
        onChange={(body) => {
          onChange({ body });
        }}
      />
      <ListEditor
        items={value.bullets}
        max={5}
        itemName="Point"
        newItem={() => ({ title: "", body: "" })}
        onChange={(bullets) => {
          onChange({ bullets });
        }}
        render={(item, set, index) => (
          <TitleBodyFields id={`${id}-point-${index}`} value={item} bodyMax={300} onChange={set} />
        )}
      />
      <TextField
        id={`${id}-button`}
        label="Button text"
        value={value.buttonLabel}
        max={60}
        onChange={(buttonLabel) => {
          onChange({ buttonLabel });
        }}
      />
      <TextField
        id={`${id}-note`}
        label="Small line under the button"
        value={value.note}
        max={120}
        onChange={(note) => {
          onChange({ note });
        }}
      />
    </>
  );
}

function ListEditor<T>({
  items,
  max,
  itemName,
  newItem,
  onChange,
  render,
}: {
  items: T[];
  max: number;
  itemName: string;
  newItem: () => T;
  onChange: (items: T[]) => void;
  render: (item: T, set: (next: T) => void, index: number) => ReactNode;
}) {
  function move(from: number, to: number) {
    const next = [...items];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) return;
    next.splice(to, 0, moved);
    onChange(next);
  }

  return (
    <div className="space-y-3">
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--admin-border)] px-4 py-6 text-center text-sm text-[var(--admin-on-surface-variant)]">
          Nothing here yet, so this section stays hidden. Add one below.
        </p>
      ) : null}
      {items.map((item, index) => (
        <div
          key={index}
          className="space-y-3 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--admin-on-surface-variant)]">
              {itemName} {index + 1}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={smallButtonClass}
                disabled={index === 0}
                aria-label={`Move ${itemName.toLowerCase()} ${index + 1} up`}
                onClick={() => {
                  move(index, index - 1);
                }}
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                className={smallButtonClass}
                disabled={index === items.length - 1}
                aria-label={`Move ${itemName.toLowerCase()} ${index + 1} down`}
                onClick={() => {
                  move(index, index + 1);
                }}
              >
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`${smallButtonClass} hover:text-[var(--admin-danger)]`}
                aria-label={`Remove ${itemName.toLowerCase()} ${index + 1}`}
                onClick={() => {
                  onChange(items.filter((_, i) => i !== index));
                }}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          {render(
            item,
            (next) => {
              onChange(items.map((current, i) => (i === index ? next : current)));
            },
            index,
          )}
        </div>
      ))}
      <button
        type="button"
        disabled={items.length >= max}
        onClick={() => {
          onChange([...items, newItem()]);
        }}
        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[var(--admin-border)] px-4 py-2 text-sm font-semibold text-[var(--admin-primary)] transition-colors hover:bg-[var(--admin-surface-high)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        Add {itemName.toLowerCase()}
        <span className="font-normal text-[var(--admin-on-surface-variant)]">
          ({items.length}/{max})
        </span>
      </button>
    </div>
  );
}
