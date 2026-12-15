import type { MembersListResponse } from "@atlas/contracts/membership/schemas/admin-members";
import { clientApi } from "../../lib/client-api";
import type { CertificateSearchOption } from "./components/CertificateSearchField";

const RESULT_LIMIT = 20;

type MemberListItem = MembersListResponse["data"]["items"][number];

/** A recipient by name, else email; never a raw member id (QA S1.12, review 2 H24). */
export function recipientOption(member: MemberListItem): CertificateSearchOption {
  const name = member.profile?.displayName?.trim() || member.accountName?.trim();
  const email = member.accountEmail ?? member.invitedEmail;
  return name
    ? { id: member.id, label: name, detail: email }
    : {
        id: member.id,
        label: email ?? "Unnamed member",
        detail: "No name yet. Add one to their profile first.",
      };
}

export async function searchRecipients(term: string): Promise<CertificateSearchOption[]> {
  const params = new URLSearchParams({ limit: String(RESULT_LIMIT), status: "ACTIVE" });
  if (term) params.set("search", term);
  const response = await clientApi.get<MembersListResponse>(`/api/v1/members?${params.toString()}`);
  return response.data.items.map(recipientOption);
}

/** Published courses only: the plain course list never returns any other kind. */
export async function searchPublishedCourses(term: string): Promise<CertificateSearchOption[]> {
  const params = new URLSearchParams({ limit: String(RESULT_LIMIT), sort: "title_asc" });
  if (term) params.set("q", term);
  const response = await clientApi.get<{ data: { items: Array<{ id: string; title: string }> } }>(
    `/api/v1/courses?${params.toString()}`,
  );
  return response.data.items.map((course) => ({ id: course.id, label: course.title }));
}
