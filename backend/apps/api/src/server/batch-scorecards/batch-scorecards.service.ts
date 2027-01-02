import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { outbox } from "@atlas/events";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import { batchesRepository, type BatchRow } from "@atlas/domain/batches/batches.repository";
import {
  batchScorecardResponseSchema,
  myScorecardsResponseSchema,
  saveScorecardMarksBodySchema,
  scorecardSettingsSchema,
  type ScorecardSettings,
} from "./batch-scorecards.schemas";

/**
 * Class scorecards (competitor plan #20). The criteria and pass mark live in
 * the batch's metadata; marks are rows in batch_scorecard_scores. The first
 * time a learner's average reaches the pass mark, their batch membership is
 * stamped and batch.scorecard_passed goes out, for an offer (plan #21).
 */

function notFound(message = "Batch not found."): AtlasHttpError {
  return new AtlasHttpError({ code: "PERMISSION_DENIED", status: 404, message });
}

function invalid(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The batch's scorecard settings, or null when it has none (or they no longer parse). */
export function readScorecardSettings(metadata: unknown): ScorecardSettings | null {
  const parsed = scorecardSettingsSchema.safeParse(asRecord(metadata)["scorecard"]);
  return parsed.success ? parsed.data : null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * A learner's average on the scorecard: only once every criterion has a mark,
 * so a half-marked learner never "passes" on one good mark.
 */
export function scorecardAverage(
  criteria: ReadonlyArray<{ key: string }>,
  marks: Readonly<Record<string, { score: number }>>,
): { average: number | null; markedCount: number } {
  const scores = criteria
    .map((criterion) => marks[criterion.key]?.score)
    .filter((score): score is number => typeof score === "number");
  if (criteria.length === 0 || scores.length < criteria.length) {
    return { average: null, markedCount: scores.length };
  }
  return {
    average: round1(scores.reduce((sum, score) => sum + score, 0) / scores.length),
    markedCount: scores.length,
  };
}

export function scorecardPassed(average: number | null, passMark: number): boolean {
  return average !== null && average >= passMark;
}

type MemberRow = {
  membership_id: string;
  name: string | null;
  email: string | null;
  scorecard_passed_at: Date | null;
};

type MarkRow = {
  membership_id: string;
  criterion_key: string;
  score: string | number;
  note: string | null;
};

async function loadMembers(tx: TenantTx, batchId: string, membershipId?: string) {
  return tx.$queryRawUnsafe<MemberRow[]>(
    `select bm.membership_id::text,
            coalesce(nullif(btrim(mp.display_name), ''), nullif(btrim(ap.name), '')) as name,
            coalesce(ap.email, m.invited_email_normalized) as email,
            bm.scorecard_passed_at
     from batch_memberships bm
     join memberships m on m.id = bm.membership_id
     left join member_profiles mp on mp.membership_id = m.id
     left join auth_principals ap on ap.id = m.auth_principal_id
     where bm.batch_id = $1::uuid and m.erased_at is null
       ${membershipId ? "and bm.membership_id = $2::uuid" : ""}
     order by lower(coalesce(mp.display_name, ap.name, '')) asc
     limit 1000`,
    ...(membershipId ? [batchId, membershipId] : [batchId]),
  );
}

async function loadMarks(tx: TenantTx, batchId: string, membershipId?: string) {
  const rows = await tx.$queryRawUnsafe<MarkRow[]>(
    `select membership_id::text, criterion_key, score, note
     from batch_scorecard_scores
     where batch_id = $1::uuid ${membershipId ? "and membership_id = $2::uuid" : ""}`,
    ...(membershipId ? [batchId, membershipId] : [batchId]),
  );
  const byMember = new Map<string, Record<string, { score: number; note: string | null }>>();
  for (const row of rows) {
    const marks = byMember.get(row.membership_id) ?? {};
    marks[row.criterion_key] = { score: Number(row.score), note: row.note };
    byMember.set(row.membership_id, marks);
  }
  return byMember;
}

async function requireBatch(tx: TenantTx, batchId: string): Promise<BatchRow> {
  const batch = await batchesRepository.findBatchById(tx, batchId);
  if (!batch) throw notFound();
  return batch;
}

/**
 * Stamps learners whose average reached the pass mark for the first time and
 * sends batch.scorecard_passed for each. A pass is never taken back: a later
 * lower mark or a raised pass mark leaves the stamp.
 */
async function recordPasses(
  tx: TenantTx,
  ctx: ServiceCtx,
  batch: BatchRow,
  settings: ScorecardSettings,
  membershipId?: string,
) {
  const [members, marks] = await Promise.all([
    loadMembers(tx, batch.id, membershipId),
    loadMarks(tx, batch.id, membershipId),
  ]);
  for (const member of members) {
    if (member.scorecard_passed_at) continue;
    const { average } = scorecardAverage(settings.criteria, marks.get(member.membership_id) ?? {});
    if (!scorecardPassed(average, settings.passMark)) continue;
    const stamped = await tx.$queryRaw<Array<{ id: string }>>`
      update batch_memberships set scorecard_passed_at = now(), updated_at = now()
      where batch_id = ${batch.id}::uuid and membership_id = ${member.membership_id}::uuid
        and scorecard_passed_at is null
      returning id::text
    `;
    if (stamped.length === 0) continue;
    await outbox.publish(tx, {
      ctx: {
        tenantId: ctx.tenantId,
        actorMembershipId: ctx.actorMembershipId,
        requestId: ctx.requestId,
      },
      eventType: "batch.scorecard_passed",
      aggregateType: "batch",
      aggregateId: batch.id,
      payload: {
        batchId: batch.id,
        batchName: batch.name,
        courseId: batch.course_id,
        membershipId: member.membership_id,
        learnerMembershipId: member.membership_id,
        average,
        passMark: settings.passMark,
        // Marks are out of 10: a certificate for the pass prints this (plan #15).
        scorePercent: average == null ? null : Math.round(average * 10),
      },
      idempotencyKey: `batch.scorecard_passed:${batch.id}:${member.membership_id}`,
    });
  }
}

export async function getBatchScorecard(tx: TenantTx, _ctx: ServiceCtx, batchId: string) {
  const batch = await requireBatch(tx, batchId);
  const settings = readScorecardSettings(batch.metadata_json);
  const [members, marks] = await Promise.all([loadMembers(tx, batchId), loadMarks(tx, batchId)]);
  const criteria = settings?.criteria ?? [];
  const learners = members.map((member) => {
    const memberMarks = marks.get(member.membership_id) ?? {};
    const { average, markedCount } = scorecardAverage(criteria, memberMarks);
    return {
      membershipId: member.membership_id,
      name: member.name ?? member.email ?? "Learner",
      email: member.email,
      marks: memberMarks,
      average,
      markedCount,
      passed:
        member.scorecard_passed_at !== null || scorecardPassed(average, settings?.passMark ?? 11),
      passedAt: member.scorecard_passed_at?.toISOString() ?? null,
    };
  });
  const averages = learners
    .map((row) => row.average)
    .filter((value): value is number => value !== null);
  const criterionAverages: Record<string, number | null> = {};
  for (const criterion of criteria) {
    const scores = learners
      .map((row) => row.marks[criterion.key]?.score)
      .filter((score): score is number => typeof score === "number");
    criterionAverages[criterion.key] =
      scores.length > 0
        ? round1(scores.reduce((sum, score) => sum + score, 0) / scores.length)
        : null;
  }
  return batchScorecardResponseSchema.parse({
    data: {
      batchId: batch.id,
      batchName: batch.name,
      settings,
      learners,
      summary: {
        learners: learners.length,
        fullyMarked: averages.length,
        passed: learners.filter((row) => row.passed).length,
        classAverage:
          averages.length > 0
            ? round1(averages.reduce((sum, value) => sum + value, 0) / averages.length)
            : null,
        criterionAverages,
      },
    },
  });
}

export async function updateBatchScorecardSettings(
  tx: TenantTx,
  ctx: ServiceCtx,
  batchId: string,
  rawBody: unknown,
) {
  const settings = scorecardSettingsSchema.parse(rawBody);
  const batch = await requireBatch(tx, batchId);
  const metadata = { ...asRecord(batch.metadata_json), scorecard: settings };
  const updated = await batchesRepository.updateBatch(tx, batchId, { metadataJson: metadata });
  if (!updated) throw notFound();
  // Marks on a criterion that was removed no longer count.
  const keys = settings.criteria.map((criterion) => criterion.key);
  await tx.$executeRaw`
    delete from batch_scorecard_scores
    where batch_id = ${batchId}::uuid and not (criterion_key = any(${keys}::text[]))
  `;
  await recordPasses(tx, ctx, updated, settings);
  return getBatchScorecard(tx, ctx, batchId);
}

export async function saveBatchScorecardMarks(
  tx: TenantTx,
  ctx: ServiceCtx,
  batchId: string,
  rawBody: unknown,
) {
  const body = saveScorecardMarksBodySchema.parse(rawBody);
  const batch = await requireBatch(tx, batchId);
  const settings = readScorecardSettings(batch.metadata_json);
  if (!settings) throw invalid("Set up the scorecard's criteria and pass mark first.");
  if (!(await batchesRepository.isMember(tx, { batchId, membershipId: body.membershipId }))) {
    throw invalid("That learner isn't in this batch.");
  }
  const known = new Set(settings.criteria.map((criterion) => criterion.key));
  for (const mark of body.marks) {
    if (!known.has(mark.criterionKey))
      throw invalid(`"${mark.criterionKey}" isn't on this scorecard.`);
    if (mark.score === null) {
      await tx.$executeRaw`
        delete from batch_scorecard_scores
        where batch_id = ${batchId}::uuid and membership_id = ${body.membershipId}::uuid
          and criterion_key = ${mark.criterionKey}
      `;
      continue;
    }
    const note = mark.note?.trim() || null;
    await tx.$executeRaw`
      insert into batch_scorecard_scores (
        id, tenant_id, batch_id, membership_id, criterion_key, score, note, scored_by_membership_id
      ) values (
        ${randomUUID()}::uuid, app.current_tenant_id(), ${batchId}::uuid, ${body.membershipId}::uuid,
        ${mark.criterionKey}, ${mark.score}::numeric, ${note}, ${ctx.actorMembershipId}::uuid
      )
      on conflict (tenant_id, batch_id, membership_id, criterion_key) do update
        set score = excluded.score,
            note = case when ${mark.note === undefined}::boolean
                        then batch_scorecard_scores.note else excluded.note end,
            scored_by_membership_id = excluded.scored_by_membership_id,
            updated_at = now()
    `;
  }
  await recordPasses(tx, ctx, batch, settings, body.membershipId);
  return getBatchScorecard(tx, ctx, batchId);
}

/** The learner's own scorecards, in every batch that has one. */
export async function listMyScorecards(tx: TenantTx, ctx: ServiceCtx) {
  const batches = await tx.$queryRaw<
    Array<{ id: string; name: string; metadata_json: unknown; scorecard_passed_at: Date | null }>
  >`
    select b.id::text, b.name, b.metadata_json, bm.scorecard_passed_at
    from batch_memberships bm
    join batches b on b.id = bm.batch_id
    where bm.membership_id = ${ctx.actorMembershipId}::uuid and b.status <> 'ARCHIVED'
    order by bm.joined_at desc
    limit 20
  `;
  const items = [];
  for (const batch of batches) {
    const settings = readScorecardSettings(batch.metadata_json);
    if (!settings) continue;
    const marks =
      (await loadMarks(tx, batch.id, ctx.actorMembershipId)).get(ctx.actorMembershipId) ?? {};
    const { average } = scorecardAverage(settings.criteria, marks);
    items.push({
      batchId: batch.id,
      batchName: batch.name,
      passMark: settings.passMark,
      criteria: settings.criteria.map((criterion) => ({
        key: criterion.key,
        label: criterion.label,
        description: criterion.description,
        score: marks[criterion.key]?.score ?? null,
        note: marks[criterion.key]?.note ?? null,
      })),
      average,
      passed: batch.scorecard_passed_at !== null || scorecardPassed(average, settings.passMark),
    });
  }
  return myScorecardsResponseSchema.parse({ data: { items } });
}
