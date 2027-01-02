-- 148: learner notices by WhatsApp (competitor plan #16, #18; 3 Jan 2027).
--
-- 1. Templates can have fill-in fields ({{1}}, {{2}} ...). Meta needs an
--    example value for each to approve the template; they are kept here.
-- 2. whatsapp_opt_ins: a learner's agreement to get notices on WhatsApp, with
--    the number, the words they agreed to and when. Opting out keeps the row
--    (status OPTED_OUT) as the record that they stopped it.
-- 3. whatsapp_notice_settings: per learner notice (seat decision, reward code
--    ...), whether it goes by WhatsApp, which approved template it uses and
--    which of the notice's fields fills each {{n}}.
--
-- Opt-ins are personal data: app.erase_member() deletes a member's
-- (backend/prisma/sql/functions/132_member_erasure.sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.whatsapp_templates
  ADD COLUMN body_examples text[] NOT NULL DEFAULT '{}';

CREATE TABLE public.whatsapp_opt_ins (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  -- Digits only, with the country code (919876543210).
  phone text NOT NULL CHECK (phone ~ '^[0-9]{8,15}$'),
  status text NOT NULL CHECK (status IN ('OPTED_IN', 'OPTED_OUT')),
  -- The exact words the learner agreed to.
  consent_text text NOT NULL CHECK (length(consent_text) BETWEEN 1 AND 1000),
  opted_in_at timestamptz NOT NULL,
  opted_out_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_opt_ins_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT whatsapp_opt_ins_member_key UNIQUE (tenant_id, membership_id),
  CONSTRAINT whatsapp_opt_ins_membership_fkey FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.memberships (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX whatsapp_opt_ins_status_idx ON public.whatsapp_opt_ins (tenant_id, status);

CREATE TABLE public.whatsapp_notice_settings (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  notice_key text NOT NULL CHECK (length(notice_key) BETWEEN 1 AND 80),
  is_enabled boolean NOT NULL DEFAULT false,
  template_id uuid,
  -- The notice field that fills {{1}}, {{2}} ... in order.
  field_keys text[] NOT NULL DEFAULT '{}',
  updated_by_membership_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_notice_settings_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT whatsapp_notice_settings_key UNIQUE (tenant_id, notice_key),
  CONSTRAINT whatsapp_notice_settings_template_fkey FOREIGN KEY (tenant_id, template_id)
    REFERENCES public.whatsapp_templates (tenant_id, id) ON DELETE SET NULL (template_id)
);

ALTER TABLE public.whatsapp_opt_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_opt_ins FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_opt_ins_tenant_isolation ON public.whatsapp_opt_ins
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY whatsapp_opt_ins_platform_scope ON public.whatsapp_opt_ins
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

ALTER TABLE public.whatsapp_notice_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_notice_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_notice_settings_tenant_isolation ON public.whatsapp_notice_settings
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY whatsapp_notice_settings_platform_scope ON public.whatsapp_notice_settings
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.whatsapp_opt_ins IS
  'A learner''s agreement to get academy notices on WhatsApp, with the number and the words agreed to.';
COMMENT ON TABLE public.whatsapp_notice_settings IS
  'Which learner notices go by WhatsApp, with which approved template and fill-in fields.';

COMMIT;
