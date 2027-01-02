import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";

export type GlossaryTermRow = {
  id: string;
  slug: string;
  term: string;
  short_definition: string;
  body: string | null;
  category: string | null;
  aliases: string[];
  related_slugs: string[];
  status: "DRAFT" | "PUBLISHED";
  created_at: Date;
  updated_at: Date;
};

export type GlossaryTermWrite = {
  slug: string;
  term: string;
  shortDefinition: string;
  body: string | null;
  category: string | null;
  aliases: string[];
  relatedSlugs: string[];
  status: "DRAFT" | "PUBLISHED";
};

const COLUMNS = `
  id::text, slug, term, short_definition, body, category, aliases, related_slugs,
  status, created_at, updated_at
`;

/** Tenant rows only: row-level security scopes every query to the academy. */
export const glossaryRepository = {
  async list(
    tx: TenantTx,
    args: { q?: string; status?: "DRAFT" | "PUBLISHED"; limit?: number },
  ): Promise<GlossaryTermRow[]> {
    const q = args.q?.trim() ?? "";
    const status = args.status ?? "";
    return tx.$queryRawUnsafe<GlossaryTermRow[]>(
      `select ${COLUMNS}
       from glossary_terms
       where ($1 = '' or status = $1)
         and (
           $2 = ''
           or term ilike '%' || $2 || '%'
           or short_definition ilike '%' || $2 || '%'
           or exists (select 1 from unnest(aliases) a where a ilike '%' || $2 || '%')
         )
       order by lower(term)
       limit $3`,
      status,
      q,
      args.limit ?? 2000,
    );
  },

  async findById(tx: TenantTx, id: string): Promise<GlossaryTermRow | null> {
    const rows = await tx.$queryRawUnsafe<GlossaryTermRow[]>(
      `select ${COLUMNS} from glossary_terms where id = $1::uuid limit 1`,
      id,
    );
    return rows[0] ?? null;
  },

  async findBySlug(tx: TenantTx, slug: string): Promise<GlossaryTermRow | null> {
    const rows = await tx.$queryRawUnsafe<GlossaryTermRow[]>(
      `select ${COLUMNS} from glossary_terms where slug = $1 limit 1`,
      slug,
    );
    return rows[0] ?? null;
  },

  async findClash(
    tx: TenantTx,
    args: { slug: string; term: string; exceptId: string | null },
  ): Promise<{ slug: string; term: string } | null> {
    const rows = await tx.$queryRawUnsafe<Array<{ slug: string; term: string }>>(
      `select slug, term from glossary_terms
       where (slug = $1 or lower(term) = lower($2))
         and ($3::uuid is null or id <> $3::uuid)
       limit 1`,
      args.slug,
      args.term,
      args.exceptId,
    );
    return rows[0] ?? null;
  },

  async listPublishedBySlugs(tx: TenantTx, slugs: string[]): Promise<GlossaryTermRow[]> {
    if (slugs.length === 0) return [];
    return tx.$queryRawUnsafe<GlossaryTermRow[]>(
      `select ${COLUMNS} from glossary_terms
       where status = 'PUBLISHED' and slug = any($1::text[])
       order by lower(term)`,
      slugs,
    );
  },

  async insert(tx: TenantTx, input: GlossaryTermWrite): Promise<GlossaryTermRow> {
    const rows = await tx.$queryRawUnsafe<GlossaryTermRow[]>(
      `insert into glossary_terms (
         id, tenant_id, slug, term, short_definition, body, category, aliases, related_slugs,
         status, created_at, updated_at
       ) values (
         $1::uuid, app.current_tenant_id(), $2, $3, $4, $5, $6, $7::text[], $8::text[], $9, now(), now()
       )
       returning ${COLUMNS}`,
      randomUUID(),
      input.slug,
      input.term,
      input.shortDefinition,
      input.body,
      input.category,
      input.aliases,
      input.relatedSlugs,
      input.status,
    );
    const row = rows[0];
    if (!row) throw new Error("GLOSSARY_INSERT_FAILED");
    return row;
  },

  async update(
    tx: TenantTx,
    id: string,
    input: GlossaryTermWrite,
  ): Promise<GlossaryTermRow | null> {
    const rows = await tx.$queryRawUnsafe<GlossaryTermRow[]>(
      `update glossary_terms
       set slug = $2, term = $3, short_definition = $4, body = $5, category = $6,
           aliases = $7::text[], related_slugs = $8::text[], status = $9, updated_at = now()
       where id = $1::uuid
       returning ${COLUMNS}`,
      id,
      input.slug,
      input.term,
      input.shortDefinition,
      input.body,
      input.category,
      input.aliases,
      input.relatedSlugs,
      input.status,
    );
    return rows[0] ?? null;
  },

  async delete(tx: TenantTx, id: string): Promise<boolean> {
    const count = await tx.$executeRawUnsafe(`delete from glossary_terms where id = $1::uuid`, id);
    return count > 0;
  },
};
