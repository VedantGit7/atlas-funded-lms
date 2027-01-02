import type { Metadata } from "next";
import type { PublicGlossaryListResponse } from "@atlas/contracts/glossary/glossary.schemas";
import { PublicGlossaryIndex } from "../../features/glossary/PublicGlossaryIndex";
import { serverApi } from "../../lib/server-api";

export const metadata: Metadata = {
  title: "Trading glossary",
  description: "Plain meanings for trading words, from A to Z.",
  alternates: { canonical: "/glossary" },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function GlossaryPage({ searchParams }: Props) {
  const params = await searchParams;
  const raw = Array.isArray(params["q"]) ? params["q"][0] : params["q"];
  const q = raw?.trim().slice(0, 120) || null;
  const response = await serverApi.get<PublicGlossaryListResponse>(
    `/api/v1/public/glossary${q ? `?q=${encodeURIComponent(q)}` : ""}`,
  );
  return <PublicGlossaryIndex data={response.data} q={q} />;
}
