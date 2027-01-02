import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import {
  glossaryListQuerySchema,
  glossaryTermBodySchema,
  type GlossaryTerm,
  type PublicGlossaryListResponse,
  type PublicGlossaryTerm,
  type PublicGlossaryTermResponse,
} from "./glossary.schemas";
import { glossaryRepository, type GlossaryTermRow } from "./glossary.repository";

function notFound(): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 404, message: "Term not found." });
}

/** "Stop-loss order" → "stop-loss-order". */
export function glossarySlugOf(term: string): string {
  return term
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

function toDto(row: GlossaryTermRow): GlossaryTerm {
  return {
    id: row.id,
    slug: row.slug,
    term: row.term,
    shortDefinition: row.short_definition,
    body: row.body,
    category: row.category,
    aliases: row.aliases,
    relatedSlugs: row.related_slugs,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function toPublic(row: GlossaryTermRow): PublicGlossaryTerm {
  return {
    slug: row.slug,
    term: row.term,
    shortDefinition: row.short_definition,
    category: row.category,
    aliases: row.aliases,
  };
}

/**
 * The same term for everyone on a given day (UTC), moving through the list
 * one day at a time so it doesn't repeat until every term has had its day.
 */
export function termOfTheDayIndex(count: number, now: Date = new Date()): number {
  if (count <= 0) return -1;
  const day = Math.floor(now.getTime() / 86_400_000);
  return day % count;
}

async function writeInput(tx: TenantTx, rawBody: unknown, exceptId: string | null) {
  const body = glossaryTermBodySchema.parse(rawBody ?? {});
  const slug = body.slug ?? glossarySlugOf(body.term);
  if (!slug) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Add a page address made of letters or numbers.",
    });
  }
  const clash = await glossaryRepository.findClash(tx, { slug, term: body.term, exceptId });
  if (clash) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 409,
      message: `“${clash.term}” already uses this term or the address /glossary/${clash.slug}.`,
    });
  }
  return {
    slug,
    term: body.term,
    shortDefinition: body.shortDefinition,
    body: body.body,
    category: body.category,
    aliases: body.aliases.filter((alias) => alias.toLowerCase() !== body.term.toLowerCase()),
    relatedSlugs: [...new Set(body.relatedSlugs.filter((related) => related !== slug))],
    status: body.status,
  };
}

export async function listGlossaryTerms(tx: TenantTx, rawQuery: unknown) {
  const query = glossaryListQuerySchema.parse(rawQuery ?? {});
  const rows = await glossaryRepository.list(tx, {
    ...(query.q ? { q: query.q } : {}),
    ...(query.status ? { status: query.status } : {}),
  });
  return { data: { items: rows.map(toDto) } };
}

export async function getGlossaryTerm(tx: TenantTx, id: string) {
  const row = await glossaryRepository.findById(tx, id);
  if (!row) throw notFound();
  return { data: toDto(row) };
}

export async function createGlossaryTerm(tx: TenantTx, rawBody: unknown) {
  const input = await writeInput(tx, rawBody, null);
  return { data: toDto(await glossaryRepository.insert(tx, input)) };
}

export async function updateGlossaryTerm(tx: TenantTx, id: string, rawBody: unknown) {
  if (!(await glossaryRepository.findById(tx, id))) throw notFound();
  const input = await writeInput(tx, rawBody, id);
  const row = await glossaryRepository.update(tx, id, input);
  if (!row) throw notFound();
  return { data: toDto(row) };
}

export async function deleteGlossaryTerm(tx: TenantTx, id: string) {
  if (!(await glossaryRepository.delete(tx, id))) throw notFound();
  return { data: { id, deleted: true as const } };
}

/** Published terms A to Z, with today's term. */
export async function listPublicGlossary(
  tx: TenantTx,
  q: string | undefined,
  now: Date = new Date(),
): Promise<PublicGlossaryListResponse> {
  const all = await glossaryRepository.list(tx, { status: "PUBLISHED" });
  const items = q ? await glossaryRepository.list(tx, { status: "PUBLISHED", q }) : all;
  const index = termOfTheDayIndex(all.length, now);
  const today = index >= 0 ? all[index] : undefined;
  return {
    data: { items: items.map(toPublic), termOfTheDay: today ? toPublic(today) : null },
  };
}

/** One published term's page, with its related terms and its neighbours A to Z. */
export async function getPublicGlossaryTerm(
  tx: TenantTx,
  slug: string,
): Promise<PublicGlossaryTermResponse> {
  const row = await glossaryRepository.findBySlug(tx, slug);
  if (!row || row.status !== "PUBLISHED") throw notFound();
  const related = await glossaryRepository.listPublishedBySlugs(tx, row.related_slugs);
  const all = await glossaryRepository.list(tx, { status: "PUBLISHED" });
  const position = all.findIndex((term) => term.id === row.id);
  const neighbour = (at: number) => {
    const term = all[at];
    return term ? { slug: term.slug, term: term.term } : null;
  };
  return {
    data: {
      ...toPublic(row),
      body: row.body,
      updatedAt: row.updated_at.toISOString(),
      related: related.map(toPublic),
      previous: position > 0 ? neighbour(position - 1) : null,
      next: position >= 0 ? neighbour(position + 1) : null,
    },
  };
}

/** Published term addresses, for the sitemap. */
export async function listPublishedGlossarySlugs(tx: TenantTx) {
  const rows = await glossaryRepository.list(tx, { status: "PUBLISHED" });
  return rows.map((row) => ({ slug: row.slug, updatedAt: row.updated_at }));
}
