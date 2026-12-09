import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { getTenantBranding } from "@atlas/domain-branding/repositories/branding.repository";
import { readRuntimeBrandingProjection } from "@atlas/domain-branding";
import { readTenantDomains } from "@atlas/domain-branding/services/domain-admin.service";
import { isValidGstin } from "@atlas/domain-config/schemas/learner-billing";
import { readLearnerBillingConfig } from "@atlas/domain-config/services/learner-billing.service";
import { listPaymentGateways } from "@atlas/domain-config/services/payment-gateway.service";
import { readTenantLegalDocument } from "../tenant-settings/tenant-legal.service";
import {
  readGoLiveSkipped,
  readTenantDefaultTimezone,
  readTenantEmailChannel,
  readTenantSeoSettings,
  updateGoLiveSkipped,
} from "../tenant-settings/tenant-settings.service";
import {
  countCompleted,
  goLiveChecklistResponseSchema,
  isDevelopmentHost,
  type GoLiveItem,
  type GoLiveItemKey,
} from "./go-live-checklist.contract";

/**
 * Builds the go-live checklist (S3.8) from the academy's live settings. Each
 * check reads the same data its settings page saves, so the list is never
 * out of date: set the time zone and the item turns done on the next load.
 */

type ServiceCtx = { tenantId: string; actorMembershipId: string; requestId: string };

/** Items that can't be left out: without them nobody can learn or pay. */
const REQUIRED: ReadonlySet<GoLiveItemKey> = new Set(["courses_live"]);

const PRICING_LABELS: Record<string, string> = {
  pay_per_course: "Learners pay per course",
  subscription: "Learners subscribe",
  cohort: "Learners pay per cohort",
  free: "Courses are free",
};

type Draft = Omit<GoLiveItem, "canSkip">;

function item(draft: Draft): GoLiveItem {
  return { ...draft, canSkip: !REQUIRED.has(draft.key) };
}

/** Each check in a guard, so one setting that can't be read doesn't hide the list. */
async function safely(
  key: GoLiveItemKey,
  build: () => Promise<GoLiveItem>,
  fallback: Omit<GoLiveItem, "key" | "status" | "detail" | "canSkip">,
): Promise<GoLiveItem> {
  try {
    return await build();
  } catch {
    return {
      key,
      status: "todo",
      detail: "This couldn't be checked just now. Open the setting to look.",
      canSkip: !REQUIRED.has(key),
      ...fallback,
    };
  }
}

async function countLiveCourses(tx: TenantTx): Promise<{ live: number; unsearchable: number }> {
  const rows = await tx.$queryRaw<Array<{ live: bigint; unsearchable: bigint }>>`
    select
      count(*)::bigint as live,
      count(*) filter (
        where not exists (
          select 1 from search_index_entries s
          where s.source_type = 'course' and s.source_id = c.id
        )
      )::bigint as unsearchable
    from courses c
    where c.deleted_at is null and c.status = 'PUBLISHED'
  `;
  const row = rows[0];
  return { live: Number(row?.live ?? 0), unsearchable: Number(row?.unsearchable ?? 0) };
}

export async function buildGoLiveChecklist(tx: TenantTx): Promise<GoLiveItem[]> {
  const billing = await readLearnerBillingConfig(tx)
    .then((response) => response.data)
    .catch(() => null);
  const isFree = billing?.pricingModel === "free";
  // The published branding, read once for the name and logo items.
  let published: ReturnType<typeof readRuntimeBrandingProjection> | null = null;
  const publishedBranding = () => (published ??= readRuntimeBrandingProjection(tx));

  const items = await Promise.all([
    safely(
      "academy_details",
      async () => {
        // What learners see is the *published* name (tab title, header,
        // emails, certificates); a name saved but not published isn't live.
        const [live, draft] = await Promise.all([publishedBranding(), getTenantBranding(tx)]);
        const liveName = live.publicName?.trim() ?? "";
        const draftName = draft?.public_name?.trim() ?? "";
        const done = liveName !== "";
        const unpublished = draftName !== "" && draftName !== liveName;
        return item({
          key: "academy_details",
          group: "academy",
          title: "Academy name",
          status: done && !unpublished ? "done" : "todo",
          detail: unpublished
            ? `"${draftName}" is saved but not published, so learners don't see it yet. Publish your branding.`
            : done
              ? `Learners see "${liveName}" in the browser tab, the site header and emails.`
              : "Add your academy's name. It's shown in the browser tab, the site header and emails.",
          href: "/admin/branding",
          actionLabel: unpublished ? "Publish" : done ? "Change name" : "Add name",
        });
      },
      {
        group: "academy",
        title: "Academy name",
        href: "/admin/branding",
        actionLabel: "Open",
      },
    ),
    safely(
      "logo",
      async () => {
        const [live, draft] = await Promise.all([publishedBranding(), getTenantBranding(tx)]);
        const liveLogo = Boolean(live.logoLightRefId || live.logoDarkRefId);
        const draftLogo = Boolean(draft?.logo_light_ref_id || draft?.logo_dark_ref_id);
        const unpublished =
          draftLogo &&
          ((draft?.logo_light_ref_id ?? null) !== live.logoLightRefId ||
            (draft?.logo_dark_ref_id ?? null) !== live.logoDarkRefId);
        const done = liveLogo && !unpublished;
        return item({
          key: "logo",
          group: "academy",
          title: "Logo",
          status: done ? "done" : "todo",
          detail: unpublished
            ? "Your new logo is saved but not published, so learners don't see it yet. Publish your branding."
            : done
              ? "Your logo is on your academy's pages and emails."
              : "Upload your logo so learners see your brand instead of a placeholder.",
          href: "/admin/branding",
          actionLabel: unpublished ? "Publish" : done ? "Change logo" : "Upload logo",
        });
      },
      { group: "academy", title: "Logo", href: "/admin/branding", actionLabel: "Open" },
    ),
    safely(
      "time_zone",
      async () => {
        const zone = (await readTenantDefaultTimezone(tx)).trim();
        const done = zone !== "" && zone !== "UTC" && zone !== "Etc/UTC";
        return item({
          key: "time_zone",
          group: "academy",
          title: "Time zone",
          status: done ? "done" : "todo",
          detail: done
            ? `Dates, reminders and live classes use ${zone.replace(/_/g, " ")}.`
            : "Your academy runs on UTC. Set your time zone so dates, reminders and live classes show the right time.",
          href: "/admin/timezones",
          actionLabel: done ? "Change" : "Set time zone",
        });
      },
      { group: "academy", title: "Time zone", href: "/admin/timezones", actionLabel: "Open" },
    ),
    safely(
      "domain",
      async () => {
        const domains = (await readTenantDomains(tx)).data.filter(
          (domain) => domain.status !== "DISABLED",
        );
        const primary = domains.find((domain) => domain.isPrimary && domain.status === "ACTIVE");
        const development = domains.filter((domain) => isDevelopmentHost(domain.hostname));
        const done = Boolean(primary) && development.length === 0;
        const detail = !primary
          ? "Your academy has no live main address. Add your domain and make it the main one."
          : development.length > 0
            ? `Remove ${development.map((domain) => domain.hostname).join(", ")}: ${development.length === 1 ? "it's an address" : "they're addresses"} only the build team uses.`
            : `Learners open your academy at ${primary.hostname}.`;
        return item({
          key: "domain",
          group: "academy",
          title: "Web address",
          status: done ? "done" : "todo",
          detail,
          href: "/admin/domains",
          actionLabel: done ? "Manage" : "Fix web address",
        });
      },
      { group: "academy", title: "Web address", href: "/admin/domains", actionLabel: "Open" },
    ),
    safely(
      "home_currency",
      () => {
        const currency = billing?.homeCurrency?.trim() ?? "";
        return Promise.resolve(
          item({
            key: "home_currency",
            group: "payments",
            title: "Home currency",
            status: currency ? "done" : isFree ? "not_needed" : "todo",
            detail: currency
              ? `Prices, revenue and invoices are in ${currency}.`
              : isFree
                ? "Your courses are free, so no currency is needed."
                : "Choose the currency your prices are in.",
            href: "/admin/learner-billing/home-currency",
            actionLabel: currency ? "Change" : "Choose currency",
          }),
        );
      },
      {
        group: "payments",
        title: "Home currency",
        href: "/admin/learner-billing/home-currency",
        actionLabel: "Open",
      },
    ),
    safely(
      "pricing_model",
      () => {
        const model = billing?.pricingModel ?? null;
        return Promise.resolve(
          item({
            key: "pricing_model",
            group: "payments",
            title: "How learners pay",
            status: model ? "done" : "todo",
            detail: model
              ? `${PRICING_LABELS[model] ?? model}.`
              : "Choose how learners pay: per course, by subscription, per cohort, or free.",
            href: "/admin/learner-billing/pricing-model",
            actionLabel: model ? "Change" : "Choose",
          }),
        );
      },
      {
        group: "payments",
        title: "How learners pay",
        href: "/admin/learner-billing/pricing-model",
        actionLabel: "Open",
      },
    ),
    safely(
      "payment_gateway",
      async () => {
        const gateways = (await listPaymentGateways(tx)).data;
        const live = gateways.find((gateway) => gateway.isConfigured && gateway.isPublished);
        return item({
          key: "payment_gateway",
          group: "payments",
          title: "Payment gateway",
          status: live ? "done" : isFree ? "not_needed" : "todo",
          detail: live
            ? `Learners pay through ${live.displayName}.`
            : isFree
              ? "Your courses are free, so no gateway is needed."
              : gateways.some((gateway) => gateway.isConfigured)
                ? "Your gateway is set up but not switched on. Publish it so learners can pay."
                : "Connect a payment gateway such as Razorpay so learners can pay.",
          href: "/admin/learner-billing/payment-gateway",
          actionLabel: live ? "Manage" : "Connect gateway",
        });
      },
      {
        group: "payments",
        title: "Payment gateway",
        href: "/admin/learner-billing/payment-gateway",
        actionLabel: "Open",
      },
    ),
    safely(
      "invoice",
      () => {
        const invoice = billing?.invoice;
        const gst = billing?.gst;
        const hasInvoice = Boolean(invoice?.businessName?.trim() && invoice.prefix?.trim());
        const gstProblem = Boolean(gst?.enabled) && !(gst?.number && isValidGstin(gst.number));
        const done = hasInvoice && !gstProblem;
        return Promise.resolve(
          item({
            key: "invoice",
            group: "payments",
            title: "Invoice details",
            status: done ? "done" : isFree ? "not_needed" : "todo",
            detail: done
              ? `Invoices are issued by ${invoice?.businessName?.trim() ?? ""}${gst?.enabled ? ", with GST" : ""}.`
              : isFree
                ? "Your courses are free, so there are no invoices."
                : gstProblem
                  ? "GST is switched on but the GSTIN is missing or not valid."
                  : "Add the business name and number prefix that go on learners' invoices.",
            href: gstProblem
              ? "/admin/learner-billing/gst"
              : "/admin/learner-billing/invoice-config",
            actionLabel: done ? "Edit" : gstProblem ? "Fix GSTIN" : "Add invoice details",
          }),
        );
      },
      {
        group: "payments",
        title: "Invoice details",
        href: "/admin/learner-billing/invoice-config",
        actionLabel: "Open",
      },
    ),
    safely(
      "email_sender",
      async () => {
        const channel = await readTenantEmailChannel(tx, "transactionalEmail");
        const done = Boolean(channel.fromName.trim() && channel.fromEmail.trim());
        return item({
          key: "email_sender",
          group: "email",
          title: "Email sender",
          status: done ? "done" : "todo",
          detail: done
            ? `Emails to learners come from ${channel.fromName.trim()} <${channel.fromEmail.trim()}>.`
            : "Emails to learners go out under the platform's default name and address. Set your academy's own.",
          href: "/admin/channels/transactional-email",
          actionLabel: done ? "Change" : "Set sender",
        });
      },
      {
        group: "email",
        title: "Email sender",
        href: "/admin/channels/transactional-email",
        actionLabel: "Open",
      },
    ),
    safely(
      "seo",
      async () => {
        const seo = await readTenantSeoSettings(tx);
        const done = seo.metaDescription.trim().length > 0;
        return item({
          key: "seo",
          group: "found",
          title: "Search engine description",
          status: done ? "done" : "todo",
          detail: done
            ? "Search engines and shared links show your description."
            : "Add a short description of your academy for search results and shared links.",
          href: "/admin/seo",
          actionLabel: done ? "Edit" : "Add description",
        });
      },
      {
        group: "found",
        title: "Search engine description",
        href: "/admin/seo",
        actionLabel: "Open",
      },
    ),
    safely(
      "legal",
      async () => {
        const [terms, privacy] = await Promise.all([
          readTenantLegalDocument(tx, "terms"),
          readTenantLegalDocument(tx, "privacy"),
        ]);
        const missing = [
          terms ? null : "terms of service",
          privacy ? null : "privacy policy",
        ].filter((name): name is string => name !== null);
        return item({
          key: "legal",
          group: "found",
          title: "Terms and privacy policy",
          status: missing.length === 0 ? "done" : "todo",
          detail:
            missing.length === 0
              ? "Your terms of service and privacy policy are published."
              : `Your ${missing.join(" and ")} ${missing.length === 1 ? "isn't" : "aren't"} published yet. Send the text to the platform team to add.`,
          href: missing.length === 0 ? "/terms" : null,
          actionLabel: missing.length === 0 ? "View" : null,
        });
      },
      { group: "found", title: "Terms and privacy policy", href: null, actionLabel: null },
    ),
    safely(
      "courses_live",
      async () => {
        const { live, unsearchable } = await countLiveCourses(tx);
        const done = live > 0 && unsearchable === 0;
        const detail =
          live === 0
            ? "Publish your first course so learners have something to join."
            : unsearchable > 0
              ? `${String(unsearchable)} of your ${String(live)} live ${live === 1 ? "course doesn't" : "courses don't"} show in course search yet.`
              : `${String(live)} ${live === 1 ? "course is" : "courses are"} live and in course search.`;
        return item({
          key: "courses_live",
          group: "found",
          title: "A course learners can find",
          status: done ? "done" : "todo",
          detail,
          href: "/studio/courses",
          actionLabel: live === 0 ? "Go to courses" : "Open courses",
        });
      },
      {
        group: "found",
        title: "A course learners can find",
        href: "/studio/courses",
        actionLabel: "Open",
      },
    ),
  ]);

  // An item the academy skipped stays skipped until it's done or unskipped.
  const skipped = new Set(await readGoLiveSkipped(tx).catch(() => [] as string[]));
  return items.map((entry) =>
    entry.status === "todo" && entry.canSkip && skipped.has(entry.key)
      ? { ...entry, status: "skipped" as const }
      : entry,
  );
}

export async function getGoLiveChecklist(tx: TenantTx) {
  const items = await buildGoLiveChecklist(tx);
  return goLiveChecklistResponseSchema.parse({
    data: { items, completed: countCompleted(items), total: items.length },
  });
}

/** Skips an item, or brings it back. */
export async function setGoLiveItemSkipped(
  tx: TenantTx,
  ctx: ServiceCtx,
  key: GoLiveItemKey,
  skipped: boolean,
) {
  if (skipped && REQUIRED.has(key)) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "This step can't be skipped: learners need a live course to join.",
    });
  }
  const current = await readGoLiveSkipped(tx);
  const next = skipped ? [...current, key] : current.filter((entry) => entry !== key);
  await updateGoLiveSkipped(tx, next);
  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: skipped ? "go_live.item_skipped" : "go_live.item_restored",
      target: { type: "tenant", id: ctx.tenantId },
      before: { skipped: current.includes(key) },
      after: { skipped },
      reason: null,
      metadata: { item: key },
    },
  );
  return getGoLiveChecklist(tx);
}
