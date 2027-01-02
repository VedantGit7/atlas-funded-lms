import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { PublicGlossaryTermResponse } from "@atlas/contracts/glossary/glossary.schemas";
import { PublicGlossaryTerm } from "../../../features/glossary/PublicGlossaryTerm";
import { loadAcademyRef } from "../../../features/public/components/catalog/public-catalog.server";
import { JsonLdScript } from "../../../features/public/seo/JsonLdScript";
import { buildGlossaryTermJsonLd } from "../../../features/public/seo/structured-data";
import { ServerApiError, serverApi } from "../../../lib/server-api";

type Props = { params: Promise<{ slug: string }> };

const loadTerm = cache(async (slug: string) => {
  try {
    const response = await serverApi.get<PublicGlossaryTermResponse>(
      `/api/v1/public/glossary/${encodeURIComponent(slug)}`,
    );
    return response.data;
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 404) return null;
    throw error;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const term = await loadTerm((await params).slug);
  if (!term) return {};
  return {
    title: `${term.term}: meaning in trading`,
    description: term.shortDefinition,
    alternates: { canonical: `/glossary/${term.slug}` },
  };
}

export default async function GlossaryTermPage({ params }: Props) {
  const term = await loadTerm((await params).slug);
  if (!term) notFound();
  const academy = await loadAcademyRef();
  return (
    <>
      <JsonLdScript data={buildGlossaryTermJsonLd(term, academy)} />
      <PublicGlossaryTerm term={term} />
    </>
  );
}
