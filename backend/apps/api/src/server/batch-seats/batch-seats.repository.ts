import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";

export type SeatRequestRow = {
  id: string;
  batch_id: string;
  membership_id: string | null;
  contact_email: string | null;
  contact_name: string | null;
  source: string;
  message: string | null;
  status: string;
  decision_note: string | null;
  created_at: Date;
  decided_at: Date | null;
  member_name: string | null;
  member_email: string | null;
};

const SELECT = `
  select r.id::text, r.batch_id::text, r.membership_id::text, r.contact_email, r.contact_name,
         r.source, r.message, r.status, r.decision_note, r.created_at, r.decided_at,
         coalesce(nullif(btrim(mp.display_name), ''), nullif(btrim(ap.name), '')) as member_name,
         coalesce(ap.email, m.invited_email_normalized) as member_email
  from batch_seat_requests r
  left join memberships m on m.id = r.membership_id
  left join member_profiles mp on mp.membership_id = m.id
  left join auth_principals ap on ap.id = m.auth_principal_id
`;

export const batchSeatsRepository = {
  async listForBatch(tx: TenantTx, batchId: string, status: "PENDING" | "DECIDED" | "ALL") {
    const filter =
      status === "PENDING"
        ? `and r.status = 'PENDING'`
        : status === "DECIDED"
          ? `and r.status in ('APPROVED', 'DECLINED')`
          : "";
    return tx.$queryRawUnsafe<SeatRequestRow[]>(
      `${SELECT} where r.batch_id = $1::uuid ${filter} order by r.created_at asc limit 500`,
      batchId,
    );
  },

  async findById(tx: TenantTx, id: string): Promise<SeatRequestRow | null> {
    const rows = await tx.$queryRawUnsafe<SeatRequestRow[]>(
      `${SELECT} where r.id = $1::uuid limit 1 for update of r`,
      id,
    );
    return rows[0] ?? null;
  },

  async findOpenForMember(tx: TenantTx, batchId: string, membershipId: string) {
    const rows = await tx.$queryRawUnsafe<SeatRequestRow[]>(
      `${SELECT} where r.batch_id = $1::uuid and r.membership_id = $2::uuid
         and r.status = 'PENDING' limit 1`,
      batchId,
      membershipId,
    );
    return rows[0] ?? null;
  },

  async findOpenForEmail(tx: TenantTx, batchId: string, email: string) {
    const rows = await tx.$queryRawUnsafe<SeatRequestRow[]>(
      `${SELECT} where r.batch_id = $1::uuid and r.membership_id is null
         and lower(r.contact_email) = lower($2) and r.status = 'PENDING' limit 1`,
      batchId,
      email,
    );
    return rows[0] ?? null;
  },

  async insert(
    tx: TenantTx,
    args: {
      batchId: string;
      membershipId: string | null;
      email: string | null;
      name: string | null;
      source: "learner" | "application" | "staff";
      submissionId: string | null;
      message: string | null;
    },
  ): Promise<string> {
    const id = randomUUID();
    await tx.$executeRawUnsafe(
      `insert into batch_seat_requests (
         id, tenant_id, batch_id, membership_id, contact_email, contact_name, source,
         marketing_submission_id, message
       ) values ($1::uuid, app.current_tenant_id(), $2::uuid, $3::uuid, $4, $5, $6, $7::uuid, $8)`,
      id,
      args.batchId,
      args.membershipId,
      args.email,
      args.name,
      args.source,
      args.submissionId,
      args.message,
    );
    return id;
  },

  async decide(
    tx: TenantTx,
    args: {
      id: string;
      status: "APPROVED" | "DECLINED" | "WITHDRAWN";
      note: string | null;
      deciderMembershipId: string | null;
      membershipId?: string | null;
    },
  ) {
    await tx.$executeRawUnsafe(
      `update batch_seat_requests
         set status = $2, decision_note = $3, decided_by_membership_id = $4::uuid,
             decided_at = now(), updated_at = now(),
             membership_id = coalesce($5::uuid, membership_id)
       where id = $1::uuid and status = 'PENDING'`,
      args.id,
      args.status,
      args.note,
      args.deciderMembershipId,
      args.membershipId ?? null,
    );
  },

  /** The open batches of a course, with seats taken, for the course page. */
  async listOpenCourseBatches(tx: TenantTx, courseId: string) {
    return tx.$queryRawUnsafe<
      Array<{
        id: string;
        name: string;
        starts_at: Date | null;
        ends_at: Date | null;
        seat_limit: number | null;
        member_count: bigint;
      }>
    >(
      `select b.id::text, b.name, b.starts_at, b.ends_at, b.seat_limit,
              (select count(*) from batch_memberships bm where bm.batch_id = b.id) as member_count
       from batches b
       where b.course_id = $1::uuid
         and b.status = 'ACTIVE'
         and (b.ends_at is null or b.ends_at > now())
       order by b.starts_at asc nulls last, b.created_at asc
       limit 12`,
      courseId,
    );
  },

  /** For each batch: whether the learner is in it, or their open or last request and queue place. */
  async learnerStandingInBatches(tx: TenantTx, batchIds: string[], membershipId: string) {
    if (batchIds.length === 0) return [];
    return tx.$queryRawUnsafe<
      Array<{
        batch_id: string;
        member: boolean;
        status: string | null;
        queue_position: bigint | null;
      }>
    >(
      `select b.id::text as batch_id,
              exists (select 1 from batch_memberships bm
                      where bm.batch_id = b.id and bm.membership_id = $2::uuid) as member,
              last.status,
              case when last.status = 'PENDING' then (
                select count(*) from batch_seat_requests q
                where q.batch_id = b.id and q.status = 'PENDING' and q.created_at <= last.created_at
              ) end as queue_position
       from batches b
       left join lateral (
         select r.status, r.created_at from batch_seat_requests r
         where r.batch_id = b.id and r.membership_id = $2::uuid
           and r.status in ('PENDING', 'DECLINED')
         order by r.created_at desc limit 1
       ) last on true
       where b.id = any($1::uuid[])`,
      batchIds,
      membershipId,
    );
  },

  async findMembershipIdByEmail(tx: TenantTx, email: string): Promise<string | null> {
    const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
      `select m.id::text from memberships m
         inner join auth_principals ap on ap.id = m.auth_principal_id
       where lower(ap.email) = lower($1) and m.status = 'ACTIVE'
       limit 1`,
      email,
    );
    return rows[0]?.id ?? null;
  },
};
