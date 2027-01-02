import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";

export type BatchRow = {
  id: string;
  tenant_id: string;
  key: string;
  name: string;
  course_id: string | null;
  status: string;
  starts_at: Date | null;
  ends_at: Date | null;
  /** How many learners it takes; null means no limit (competitor plan #18). */
  seat_limit: number | null;
  /** Learners in it now, when the query counted them. */
  member_count: number;
  /** Seat requests waiting for a decision, when the query counted them. */
  pending_count: number;
  metadata_json: unknown;
  created_at: Date;
  updated_at: Date;
};

function toDateOrNull(value: unknown): Date | null {
  return value instanceof Date ? value : null;
}

function mapBatchRow(row: Record<string, unknown>): BatchRow {
  return {
    id: String(row["id"]),
    tenant_id: String(row["tenant_id"]),
    key: String(row["key"]),
    name: String(row["name"]),
    course_id: typeof row["course_id"] === "string" ? row["course_id"] : null,
    status: String(row["status"]),
    starts_at: toDateOrNull(row["starts_at"]),
    ends_at: toDateOrNull(row["ends_at"]),
    seat_limit: row["seat_limit"] == null ? null : Number(row["seat_limit"]),
    member_count: Number(row["member_count"] ?? 0),
    pending_count: Number(row["pending_count"] ?? 0),
    metadata_json: row["metadata_json"] ?? null,
    created_at: row["created_at"] as Date,
    updated_at: row["updated_at"] as Date,
  };
}

export const batchesRepository = {
  async insertBatch(
    tx: TenantTx,
    args: {
      key: string;
      name: string;
      courseId?: string | null;
      status: string;
      seatLimit?: number | null;
      startsAt?: Date | null;
      endsAt?: Date | null;
      metadataJson?: unknown;
    },
  ): Promise<BatchRow> {
    const id = randomUUID();
    const rows = await tx.$queryRaw<Array<Record<string, unknown>>>`
      insert into batches (
        id, tenant_id, key, name, course_id, status, seat_limit, starts_at, ends_at,
        metadata_json, created_at, updated_at
      )
      values (
        ${id}::uuid,
        current_setting('app.tenant_id', true)::uuid,
        ${args.key},
        ${args.name},
        ${args.courseId ?? null}::uuid,
        ${args.status}::"EntityStatus",
        ${args.seatLimit ?? null}::int,
        ${args.startsAt ?? null}::timestamptz,
        ${args.endsAt ?? null}::timestamptz,
        ${args.metadataJson ? JSON.stringify(args.metadataJson) : null}::jsonb,
        now(),
        now()
      )
      returning *
    `;
    const row = rows[0];
    if (!row) throw new Error("BATCH_INSERT_FAILED");
    return mapBatchRow(row);
  },

  async listBatches(tx: TenantTx): Promise<BatchRow[]> {
    const rows = await tx.$queryRaw<Array<Record<string, unknown>>>`
      select b.*,
        (select count(*) from batch_memberships bm where bm.batch_id = b.id) as member_count,
        (select count(*) from batch_seat_requests r
          where r.batch_id = b.id and r.status = 'PENDING') as pending_count
      from batches b
      order by b.created_at desc
      limit 100
    `;
    return rows.map(mapBatchRow);
  },

  async findBatchById(tx: TenantTx, batchId: string): Promise<BatchRow | null> {
    const rows = await tx.$queryRaw<Array<Record<string, unknown>>>`
      select b.*,
        (select count(*) from batch_memberships bm where bm.batch_id = b.id) as member_count,
        (select count(*) from batch_seat_requests r
          where r.batch_id = b.id and r.status = 'PENDING') as pending_count
      from batches b
      where b.id = ${batchId}::uuid
      limit 1
    `;
    return rows[0] ? mapBatchRow(rows[0]) : null;
  },

  async updateBatch(
    tx: TenantTx,
    batchId: string,
    args: {
      name?: string;
      status?: string;
      metadataJson?: unknown;
      courseId?: string | null;
      seatLimit?: number | null;
      startsAt?: Date | null;
      endsAt?: Date | null;
    },
  ): Promise<BatchRow | null> {
    const existing = await this.findBatchById(tx, batchId);
    if (!existing) return null;

    const courseId = args.courseId !== undefined ? args.courseId : existing.course_id;
    const seatLimit = args.seatLimit !== undefined ? args.seatLimit : existing.seat_limit;
    const startsAt = args.startsAt !== undefined ? args.startsAt : existing.starts_at;
    const endsAt = args.endsAt !== undefined ? args.endsAt : existing.ends_at;
    const rows = await tx.$queryRaw<Array<Record<string, unknown>>>`
      update batches
      set
        name = ${args.name ?? existing.name},
        status = ${args.status ?? existing.status}::"EntityStatus",
        course_id = ${courseId}::uuid,
        seat_limit = ${seatLimit}::int,
        starts_at = ${startsAt}::timestamptz,
        ends_at = ${endsAt}::timestamptz,
        metadata_json = ${args.metadataJson !== undefined ? JSON.stringify(args.metadataJson) : existing.metadata_json}::jsonb,
        updated_at = now()
      where id = ${batchId}::uuid
      returning id
    `;
    return rows[0] ? this.findBatchById(tx, batchId) : null;
  },

  /** Whether the learner is already in the batch. */
  async isMember(tx: TenantTx, args: { batchId: string; membershipId: string }): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      select id::text from batch_memberships
      where batch_id = ${args.batchId}::uuid and membership_id = ${args.membershipId}::uuid
      limit 1
    `;
    return rows.length > 0;
  },

  /** Learners in the batch now, counted under a lock so two approvals can't both take the last seat. */
  async countMembersLocked(tx: TenantTx, batchId: string): Promise<number> {
    await tx.$queryRaw`select id from batches where id = ${batchId}::uuid for update`;
    const rows = await tx.$queryRaw<Array<{ n: bigint }>>`
      select count(*)::bigint as n from batch_memberships where batch_id = ${batchId}::uuid
    `;
    return Number(rows[0]?.n ?? 0n);
  },

  async deleteBatch(tx: TenantTx, batchId: string): Promise<boolean> {
    // Live sessions outlive their batch (the foreign key restricts).
    await tx.$executeRaw`
      update live_sessions set batch_id = null, updated_at = now() where batch_id = ${batchId}::uuid
    `;
    const count = await tx.$executeRaw`
      delete from batches where id = ${batchId}::uuid
    `;
    return count > 0;
  },

  async assignMember(
    tx: TenantTx,
    args: { batchId: string; membershipId: string },
  ): Promise<{ joined_at: Date }> {
    const id = randomUUID();
    const rows = await tx.$queryRaw<Array<{ joined_at: Date }>>`
      insert into batch_memberships (id, tenant_id, batch_id, membership_id, joined_at, created_at, updated_at)
      values (
        ${id}::uuid,
        current_setting('app.tenant_id', true)::uuid,
        ${args.batchId}::uuid,
        ${args.membershipId}::uuid,
        now(),
        now(),
        now()
      )
      on conflict (tenant_id, batch_id, membership_id) do update set updated_at = now()
      returning joined_at
    `;
    const row = rows[0];
    if (!row) throw new Error("BATCH_MEMBER_ASSIGN_FAILED");
    return row;
  },
};
