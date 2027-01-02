-- 141: glossary (competitor plan #3, 3 Jan 2027).
--
-- Each academy keeps its own glossary of trading terms: an A to Z list,
-- search, a public page per term, and links to terms from inside lessons
-- (an article links a word with the address glossary:{slug}). A published
-- term is public; a draft is seen only in Studio.
--
-- No personal data: terms are academy content, so app.erase_member() has
-- nothing to remove here.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.glossary_terms (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 1 AND 80),
  term text NOT NULL CHECK (length(btrim(term)) BETWEEN 1 AND 120),
  short_definition text NOT NULL CHECK (length(btrim(short_definition)) BETWEEN 1 AND 300),
  body text CHECK (body IS NULL OR length(body) <= 10000),
  category text CHECK (category IS NULL OR length(category) <= 60),
  aliases text[] NOT NULL DEFAULT '{}' CHECK (cardinality(aliases) <= 20),
  related_slugs text[] NOT NULL DEFAULT '{}' CHECK (cardinality(related_slugs) <= 20),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT glossary_terms_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT glossary_terms_slug_key UNIQUE (tenant_id, slug)
);

CREATE UNIQUE INDEX glossary_terms_term_key ON public.glossary_terms (tenant_id, lower(term));
CREATE INDEX glossary_terms_status_idx ON public.glossary_terms (tenant_id, status, lower(term));

ALTER TABLE public.glossary_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.glossary_terms FORCE ROW LEVEL SECURITY;
CREATE POLICY glossary_terms_tenant_isolation ON public.glossary_terms
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY glossary_terms_platform_scope ON public.glossary_terms
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.glossary_terms IS
  'A glossary term of one academy: its page, short definition for lesson hover cards, and related terms.';

COMMIT;
