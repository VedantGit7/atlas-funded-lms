import type { TenantTx } from "@atlas/db";

/**
 * Support conversations are messenger conversations whose metadata names the
 * learner who opened them (`learnerMembershipId`). Staff see every
 * conversation in the Messenger inbox; a learner sees only their own.
 */
export const SUPPORT_SOURCE = "learner_support";

export type SupportConversationRow = {
  id: string;
  subject: string | null;
  status: string;
  updated_at: Date;
  message_count: number;
  last_body: string | null;
  last_sender: string | null;
  last_sent_at: Date | null;
};

export type SupportMessageRow = {
  id: string;
  body: string;
  sent_at: Date;
  sender_membership_id: string;
  sender_name: string | null;
};

export const supportRepository = {
  async listForLearner(tx: TenantTx, membershipId: string): Promise<SupportConversationRow[]> {
    return tx.$queryRaw<SupportConversationRow[]>`
      select
        c.id::text,
        c.subject,
        c.status,
        c.updated_at,
        (select count(*)::int from messenger_messages m
          where m.conversation_id = c.id and m.tenant_id = c.tenant_id) as message_count,
        last.body as last_body,
        last.sender_membership_id::text as last_sender,
        last.sent_at as last_sent_at
      from messenger_conversations c
      left join lateral (
        select m.body, m.sender_membership_id, m.sent_at
        from messenger_messages m
        where m.conversation_id = c.id and m.tenant_id = c.tenant_id
        order by m.sent_at desc, m.id desc
        limit 1
      ) last on true
      where c.tenant_id = current_setting('app.tenant_id')::uuid
        and c.metadata_json->>'learnerMembershipId' = ${membershipId}
      order by c.updated_at desc, c.id desc
      limit 100
    `;
  },

  async findForLearner(
    tx: TenantTx,
    args: { conversationId: string; membershipId: string },
  ): Promise<SupportConversationRow | null> {
    const rows = await tx.$queryRaw<SupportConversationRow[]>`
      select
        c.id::text,
        c.subject,
        c.status,
        c.updated_at,
        (select count(*)::int from messenger_messages m
          where m.conversation_id = c.id and m.tenant_id = c.tenant_id) as message_count,
        null::text as last_body,
        null::text as last_sender,
        null::timestamptz as last_sent_at
      from messenger_conversations c
      where c.id = ${args.conversationId}::uuid
        and c.tenant_id = current_setting('app.tenant_id')::uuid
        and c.metadata_json->>'learnerMembershipId' = ${args.membershipId}
      limit 1
    `;
    return rows[0] ?? null;
  },

  /** The learner a conversation belongs to, or null for a staff-only thread. */
  async findLearnerOf(tx: TenantTx, conversationId: string): Promise<string | null> {
    const rows = await tx.$queryRaw<Array<{ learner: string | null }>>`
      select c.metadata_json->>'learnerMembershipId' as learner
      from messenger_conversations c
      where c.id = ${conversationId}::uuid
        and c.tenant_id = current_setting('app.tenant_id')::uuid
      limit 1
    `;
    return rows[0]?.learner ?? null;
  },

  /** Oldest first, with each sender's community name. */
  async listMessages(tx: TenantTx, conversationId: string): Promise<SupportMessageRow[]> {
    return tx.$queryRaw<SupportMessageRow[]>`
      select
        m.id::text,
        m.body,
        m.sent_at,
        m.sender_membership_id::text,
        coalesce(nullif(btrim(mp.display_name), ''), nullif(btrim(ap.name), '')) as sender_name
      from messenger_messages m
      left join memberships ms on ms.id = m.sender_membership_id and ms.tenant_id = m.tenant_id
      left join member_profiles mp
        on mp.membership_id = ms.id
       and mp.tenant_id = ms.tenant_id
       and mp.deleted_at is null
      left join auth_principals ap on ap.id = ms.auth_principal_id
      where m.conversation_id = ${conversationId}::uuid
        and m.tenant_id = current_setting('app.tenant_id')::uuid
      order by m.sent_at asc, m.id asc
      limit 500
    `;
  },

  /** A learner writing again reopens a conversation staff had closed. */
  async reopen(tx: TenantTx, conversationId: string): Promise<void> {
    await tx.$executeRaw`
      update messenger_conversations
      set status = 'open', updated_at = now()
      where id = ${conversationId}::uuid
        and status <> 'open'
    `;
  },
};
