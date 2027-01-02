import type { TenantTx } from "@atlas/db";
import type { ServiceCtx } from "../shared/domain.types";
import {
  assignBatchMemberBodySchema,
  assignBatchMemberResponseSchema,
  batchListResponseSchema,
  batchResponseSchema,
  createBatchBodySchema,
  updateBatchBodySchema,
} from "./batches.dto";
import { batchFull, batchNotFound } from "./batches.errors";
import { batchesRepository, type BatchRow } from "./batches.repository";

function toDto(row: BatchRow) {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    courseId: row.course_id,
    status: row.status as "ACTIVE" | "INACTIVE" | "ARCHIVED",
    startsAt: row.starts_at?.toISOString() ?? null,
    endsAt: row.ends_at?.toISOString() ?? null,
    seatLimit: row.seat_limit,
    memberCount: row.member_count,
    pendingRequestCount: row.pending_count,
    createdAt: row.created_at.toISOString(),
  };
}

function dateOrNull(value: string | null | undefined): Date | null {
  return value ? new Date(value) : null;
}

/**
 * Takes a seat in the batch for the learner, refusing when the batch is full
 * (competitor plan #18). A learner already in it keeps their seat.
 */
export async function takeBatchSeat(
  tx: TenantTx,
  args: { batchId: string; membershipId: string },
): Promise<{ joined_at: Date }> {
  const batch = await batchesRepository.findBatchById(tx, args.batchId);
  if (!batch) throw batchNotFound();
  if (!(await batchesRepository.isMember(tx, args))) {
    const taken = await batchesRepository.countMembersLocked(tx, args.batchId);
    if (batch.seat_limit != null && taken >= batch.seat_limit) throw batchFull();
  }
  return batchesRepository.assignMember(tx, args);
}

export async function createBatch(tx: TenantTx, _ctx: ServiceCtx, rawBody: unknown) {
  const body = createBatchBodySchema.parse(rawBody);
  const row = await batchesRepository.insertBatch(tx, {
    key: body.key,
    name: body.name,
    courseId: body.courseId ?? null,
    status: body.status,
    seatLimit: body.seatLimit ?? null,
    startsAt: dateOrNull(body.startsAt),
    endsAt: dateOrNull(body.endsAt),
    metadataJson: body.metadataJson,
  });
  return batchResponseSchema.parse({ data: toDto(row) });
}

export async function listBatches(tx: TenantTx, _ctx: ServiceCtx) {
  const rows = await batchesRepository.listBatches(tx);
  return batchListResponseSchema.parse({ data: { items: rows.map(toDto) } });
}

export async function getBatch(tx: TenantTx, _ctx: ServiceCtx, batchId: string) {
  const row = await batchesRepository.findBatchById(tx, batchId);
  if (!row) throw batchNotFound();
  return batchResponseSchema.parse({ data: toDto(row) });
}

export async function updateBatch(
  tx: TenantTx,
  _ctx: ServiceCtx,
  batchId: string,
  rawBody: unknown,
) {
  const body = updateBatchBodySchema.parse(rawBody);
  const row = await batchesRepository.updateBatch(tx, batchId, {
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.status !== undefined ? { status: body.status } : {}),
    ...(body.metadataJson !== undefined ? { metadataJson: body.metadataJson } : {}),
    ...(body.courseId !== undefined ? { courseId: body.courseId } : {}),
    ...(body.seatLimit !== undefined ? { seatLimit: body.seatLimit } : {}),
    ...(body.startsAt !== undefined ? { startsAt: dateOrNull(body.startsAt) } : {}),
    ...(body.endsAt !== undefined ? { endsAt: dateOrNull(body.endsAt) } : {}),
  });
  if (!row) throw batchNotFound();
  return batchResponseSchema.parse({ data: toDto(row) });
}

export async function deleteBatch(tx: TenantTx, _ctx: ServiceCtx, batchId: string) {
  const deleted = await batchesRepository.deleteBatch(tx, batchId);
  if (!deleted) throw batchNotFound();
  return { data: { deleted: true } };
}

export async function assignBatchMember(
  tx: TenantTx,
  _ctx: ServiceCtx,
  batchId: string,
  rawBody: unknown,
) {
  const body = assignBatchMemberBodySchema.parse(rawBody);
  const batch = await batchesRepository.findBatchById(tx, batchId);
  if (!batch) throw batchNotFound();

  const result = await takeBatchSeat(tx, { batchId, membershipId: body.membershipId });

  return assignBatchMemberResponseSchema.parse({
    data: {
      batchId,
      membershipId: body.membershipId,
      joinedAt: result.joined_at.toISOString(),
    },
  });
}
