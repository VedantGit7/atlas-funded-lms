import { serverApi } from "../../../lib/server-api";
import type { SettingsFormOptions } from "./CompetitionSettingsForm";

type Named = { id: string; name: string };
type BadgeList = { data: { items: Array<{ id: string; name: string; status: string }> } };
type TemplateList = { data: Array<{ id: string; name: string; status: string }> };
type CourseList = { data: { items: Array<{ id: string; title: string }> } };
type PlanList = { data: { items: Array<{ id: string; title: string; status: string }> } };
type BillingConfig = { data: { homeCurrency: string | null } };

async function softGet<T>(path: string): Promise<T | null> {
  try {
    return await serverApi.get<T>(path);
  } catch {
    // A picker that can't load just shows as empty; the rest of the form still works.
    return null;
  }
}

const byName = (a: Named, b: Named) => a.name.localeCompare(b.name);

/** Everything the settings form offers to pick from. */
export async function loadSettingsFormOptions(): Promise<SettingsFormOptions> {
  const [badges, templates, courses, plans, billing] = await Promise.all([
    softGet<BadgeList>("/api/v1/badges"),
    softGet<TemplateList>("/api/v1/certificate-templates"),
    softGet<CourseList>("/api/v1/courses?view=studio&limit=100"),
    softGet<PlanList>("/api/v1/learner-subscription-plans?limit=100"),
    softGet<BillingConfig>("/api/v1/learner-billing/config"),
  ]);
  return {
    badges: (badges?.data.items ?? [])
      // Only active badges can be awarded.
      .filter((badge) => badge.status === "ACTIVE")
      .map(({ id, name }) => ({ id, name }))
      .sort(byName),
    certificateTemplates: (templates?.data ?? [])
      .filter((template) => template.status === "PUBLISHED")
      .map(({ id, name }) => ({ id, name }))
      .sort(byName),
    courses: (courses?.data.items ?? []).map(({ id, title }) => ({ id, name: title })).sort(byName),
    plans: (plans?.data.items ?? [])
      .filter((plan) => plan.status !== "archived")
      .map(({ id, title }) => ({ id, name: title }))
      .sort(byName),
    defaultCurrency: billing?.data.homeCurrency ?? "USD",
  };
}
