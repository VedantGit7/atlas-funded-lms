import type { Metadata } from "next";
import type { PublicResultsResponse } from "@atlas/contracts/results-wall/results-wall.schemas";
import { PublicResultsWall } from "../../features/results-wall/PublicResultsWall";
import { RESULT_KINDS } from "../../features/results-wall/results-wall-model";
import { serverApi } from "../../lib/server-api";

export const metadata: Metadata = {
  title: "Learner results",
  description: "Milestones our learners shared with us, checked before they go up.",
  alternates: { canonical: "/results" },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ResultsPage({ searchParams }: Props) {
  const params = await searchParams;
  const raw = Array.isArray(params["kind"]) ? params["kind"][0] : params["kind"];
  const kind = RESULT_KINDS.some((entry) => entry.value === raw) ? (raw ?? null) : null;
  const response = await serverApi.get<PublicResultsResponse>(
    `/api/v1/public/results-wall${kind ? `?kind=${encodeURIComponent(kind)}` : ""}`,
  );
  return <PublicResultsWall data={response.data} kind={kind} />;
}
