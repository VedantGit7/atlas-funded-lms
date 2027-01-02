import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import {
  glossaryBookmarkResponseSchema,
  myBookmarksQuerySchema,
  mySavedTermsResponseSchema,
} from "./bookmarks.schemas";

/**
 * Saved glossary terms (competitor plan #9): a learner saves a published term
 * and finds it on the "Saved" page with their saved lessons. A term that is
 * unpublished later stays saved but is left off the list until it is back.
 */

async function publishedTermId(tx: TenantTx, slug: string): Promise<string | null> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    select id::text from glossary_terms
    where slug = ${slug} and status = 'PUBLISHED'
    limit 1
  `;
  return rows[0]?.id ?? null;
}

function termNotFound(): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 404, message: "Term not found." });
}

async function stateOf(tx: TenantTx, ctx: ServiceCtx, slug: string, termId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    select id::text from glossary_bookmarks
    where membership_id = ${ctx.actorMembershipId}::uuid and term_id = ${termId}::uuid
    limit 1
  `;
  return glossaryBookmarkResponseSchema.parse({ data: { slug, saved: rows.length > 0 } });
}

export async function getGlossaryBookmark(tx: TenantTx, ctx: ServiceCtx, slug: string) {
  const termId = await publishedTermId(tx, slug);
  if (!termId) throw termNotFound();
  return stateOf(tx, ctx, slug, termId);
}

export async function saveGlossaryBookmark(tx: TenantTx, ctx: ServiceCtx, slug: string) {
  const termId = await publishedTermId(tx, slug);
  if (!termId) throw termNotFound();
  await tx.$executeRaw`
    insert into glossary_bookmarks (id, tenant_id, membership_id, term_id)
    values (
      ${randomUUID()}::uuid,
      app.current_tenant_id(),
      ${ctx.actorMembershipId}::uuid,
      ${termId}::uuid
    )
    on conflict (tenant_id, membership_id, term_id) do nothing
  `;
  return stateOf(tx, ctx, slug, termId);
}

export async function removeGlossaryBookmark(tx: TenantTx, ctx: ServiceCtx, slug: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    select id::text from glossary_terms where slug = ${slug} limit 1
  `;
  const termId = rows[0]?.id;
  if (!termId) throw termNotFound();
  await tx.$executeRaw`
    delete from glossary_bookmarks
    where membership_id = ${ctx.actorMembershipId}::uuid and term_id = ${termId}::uuid
  `;
  return glossaryBookmarkResponseSchema.parse({ data: { slug, saved: false } });
}

export async function listMySavedTerms(tx: TenantTx, ctx: ServiceCtx, rawQuery: unknown) {
  const query = myBookmarksQuerySchema.parse(rawQuery ?? {});
  const like = query.q ? `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      slug: string;
      term: string;
      short_definition: string;
      category: string | null;
      created_at: Date;
    }>
  >`
    select b.id::text, t.slug, t.term, t.short_definition, t.category, b.created_at
    from glossary_bookmarks b
    join glossary_terms t on t.id = b.term_id
    where b.membership_id = ${ctx.actorMembershipId}::uuid
      and t.status = 'PUBLISHED'
      and (
        ${like}::text is null
        or t.term ilike ${like}
        or t.short_definition ilike ${like}
      )
    order by b.created_at desc
    limit 200
  `;
  return mySavedTermsResponseSchema.parse({
    data: {
      items: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        term: row.term,
        shortDefinition: row.short_definition,
        category: row.category,
        savedAt: row.created_at.toISOString(),
      })),
    },
  });
}
