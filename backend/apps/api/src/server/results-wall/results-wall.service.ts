import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import {
  confirmAssetUpload,
  createSignedAssetDownload,
} from "@atlas/storage/asset-reference.service";
import { findAssetReferenceById } from "@atlas/storage/asset-reference.repository";
import { getStorageProvider } from "@atlas/storage/providers/storage-provider-factory";
import { createSignedUpload } from "@atlas/storage/signed-upload";
import { notifyLearners } from "../notifications/learner-notifications";
import {
  RESULT_KIND_LABELS,
  createResultBodySchema,
  decideResultBodySchema,
  myResultResponseSchema,
  myResultsResponseSchema,
  proofLinkResponseSchema,
  proofUploadBodySchema,
  publicResultsResponseSchema,
  staffResultResponseSchema,
  staffResultsQuerySchema,
  staffResultsResponseSchema,
  updateMyResultBodySchema,
  type NameDisplay,
  type ResultKind,
} from "./results-wall.schemas";

/**
 * The results wall (competitor plan #17). The proof screenshot is private
 * storage (purpose results.proof, resource = the learner), seen only by staff
 * through a short-lived link; the public wall shows the headline, story and
 * the learner's chosen name, never the proof. Educational framing: results
 * are the learner's own and no earnings are promised.
 */

function notFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Result not found.",
  });
}

function invalid(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

/** The name as the public wall shows it, from the learner's display name. */
export function shownNameOf(fullName: string | null, mode: NameDisplay): string {
  const words = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (mode === "anonymous" || words.length === 0) return "A learner";
  if (mode === "full") return words.join(" ");
  if (mode === "first_name") return words[0] ?? "A learner";
  return words.map((word) => `${word.charAt(0).toUpperCase()}.`).join(" ");
}

type EntryRow = {
  id: string;
  membership_id: string;
  kind: string;
  headline: string;
  story: string | null;
  achieved_on: Date | null;
  proof_asset_reference_id: string | null;
  name_display: string;
  status: string;
  review_note: string | null;
  reviewed_at: Date | null;
  created_at: Date;
  learner_name: string | null;
  learner_email: string | null;
};

const SELECT = `
  select e.id::text, e.membership_id::text, e.kind, e.headline, e.story, e.achieved_on,
         e.proof_asset_reference_id::text, e.name_display, e.status, e.review_note,
         e.reviewed_at, e.created_at,
         coalesce(nullif(btrim(mp.display_name), ''), nullif(btrim(ap.name), '')) as learner_name,
         coalesce(ap.email, m.invited_email_normalized) as learner_email
  from results_wall_entries e
  join memberships m on m.id = e.membership_id
  left join member_profiles mp on mp.membership_id = m.id
  left join auth_principals ap on ap.id = m.auth_principal_id
`;

function dayOf(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

function toMine(row: EntryRow) {
  return {
    id: row.id,
    kind: row.kind as ResultKind,
    headline: row.headline,
    story: row.story,
    achievedOn: dayOf(row.achieved_on),
    hasProof: row.proof_asset_reference_id !== null,
    nameDisplay: row.name_display as NameDisplay,
    shownAs: shownNameOf(row.learner_name, row.name_display as NameDisplay),
    status: row.status as "PENDING" | "APPROVED" | "DECLINED" | "WITHDRAWN",
    reviewNote: row.review_note,
    createdAt: row.created_at.toISOString(),
  };
}

function toStaff(row: EntryRow) {
  return {
    ...toMine(row),
    membershipId: row.membership_id,
    learnerName: row.learner_name ?? row.learner_email ?? "Learner",
    learnerEmail: row.learner_email,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
  };
}

async function findEntry(tx: TenantTx, id: string, lock = false): Promise<EntryRow | null> {
  const rows = await tx.$queryRawUnsafe<EntryRow[]>(
    `${SELECT} where e.id = $1::uuid limit 1 ${lock ? "for update of e" : ""}`,
    id,
  );
  return rows[0] ?? null;
}

/** The learner asks to upload a proof screenshot; private, tied to their account. */
export async function createResultProofUpload(tx: TenantTx, ctx: ServiceCtx, rawBody: unknown) {
  const body = proofUploadBodySchema.parse(rawBody);
  try {
    return await createSignedUpload(
      tx,
      { tenantId: ctx.tenantId },
      {
        purpose: "results.proof",
        resourceType: "results_proof",
        resourceId: ctx.actorMembershipId,
        fileName: body.fileName,
        contentType: body.contentType,
        sizeBytes: body.sizeBytes,
        visibility: "private",
      },
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "ASSET_SIZE_LIMIT_EXCEEDED" ||
        error.message === "UNSUPPORTED_RESULTS_PROOF_TYPE")
    ) {
      throw invalid("Upload a PNG, JPG or WebP screenshot, up to the size limit.");
    }
    throw error;
  }
}

export async function listMyResults(tx: TenantTx, ctx: ServiceCtx) {
  const rows = await tx.$queryRawUnsafe<EntryRow[]>(
    `${SELECT} where e.membership_id = $1::uuid and e.status <> 'WITHDRAWN'
     order by e.created_at desc limit 50`,
    ctx.actorMembershipId,
  );
  return myResultsResponseSchema.parse({ data: { items: rows.map(toMine) } });
}

export async function createMyResult(tx: TenantTx, ctx: ServiceCtx, rawBody: unknown) {
  const body = createResultBodySchema.parse(rawBody);
  const open = await tx.$queryRaw<Array<{ n: bigint }>>`
    select count(*)::bigint as n from results_wall_entries
    where membership_id = ${ctx.actorMembershipId}::uuid and status = 'PENDING'
  `;
  if (Number(open[0]?.n ?? 0n) >= 5) {
    throw invalid("You have 5 results waiting for review. Wait for those first.");
  }
  if (body.achievedOn && body.achievedOn > new Date().toISOString().slice(0, 10)) {
    throw invalid("The date can't be in the future.");
  }
  let proofId: string | null = null;
  if (body.proofAssetReferenceId) {
    const asset = await findAssetReferenceById(tx, body.proofAssetReferenceId);
    if (
      !asset ||
      asset.purpose !== "results.proof" ||
      asset.resource_id !== ctx.actorMembershipId
    ) {
      throw invalid("Upload the screenshot again.");
    }
    if (asset.status !== "READY") {
      try {
        await confirmAssetUpload(
          tx,
          getStorageProvider(),
          { tenantId: ctx.tenantId },
          {
            assetReferenceId: asset.id,
          },
        );
      } catch {
        throw invalid("The screenshot couldn't be checked. Choose it again.");
      }
    }
    proofId = asset.id;
  }
  const id = randomUUID();
  await tx.$executeRaw`
    insert into results_wall_entries (
      id, tenant_id, membership_id, kind, headline, story, achieved_on,
      proof_asset_reference_id, name_display
    ) values (
      ${id}::uuid, app.current_tenant_id(), ${ctx.actorMembershipId}::uuid, ${body.kind},
      ${body.headline.trim()}, ${body.story?.trim() || null}, ${body.achievedOn ?? null}::date,
      ${proofId}::uuid, ${body.nameDisplay}
    )
  `;
  const row = await findEntry(tx, id);
  if (!row) throw notFound();
  return myResultResponseSchema.parse({ data: toMine(row) });
}

/** The learner changes how their name shows; it applies to the wall at once. */
export async function updateMyResult(tx: TenantTx, ctx: ServiceCtx, id: string, rawBody: unknown) {
  const body = updateMyResultBodySchema.parse(rawBody);
  const row = await findEntry(tx, id, true);
  if (!row || row.membership_id !== ctx.actorMembershipId || row.status === "WITHDRAWN") {
    throw notFound();
  }
  await tx.$executeRaw`
    update results_wall_entries set name_display = ${body.nameDisplay}, updated_at = now()
    where id = ${id}::uuid
  `;
  const updated = await findEntry(tx, id);
  if (!updated) throw notFound();
  return myResultResponseSchema.parse({ data: toMine(updated) });
}

/** The learner takes a result down (or back before review). */
export async function withdrawMyResult(tx: TenantTx, ctx: ServiceCtx, id: string) {
  const row = await findEntry(tx, id, true);
  if (!row || row.membership_id !== ctx.actorMembershipId || row.status === "WITHDRAWN") {
    throw notFound();
  }
  await tx.$executeRaw`
    update results_wall_entries set status = 'WITHDRAWN', updated_at = now() where id = ${id}::uuid
  `;
  const updated = await findEntry(tx, id);
  if (!updated) throw notFound();
  return myResultResponseSchema.parse({ data: toMine(updated) });
}

export async function listResultsForReview(tx: TenantTx, _ctx: ServiceCtx, rawQuery: unknown) {
  const query = staffResultsQuerySchema.parse(rawQuery ?? {});
  const rows = await tx.$queryRawUnsafe<EntryRow[]>(
    `${SELECT} where ${query.status === "ALL" ? "e.status <> 'WITHDRAWN'" : "e.status = $1"}
     order by ${query.status === "PENDING" ? "e.created_at asc" : "coalesce(e.reviewed_at, e.created_at) desc"}
     limit 200`,
    ...(query.status === "ALL" ? [] : [query.status]),
  );
  return staffResultsResponseSchema.parse({ data: { items: rows.map(toStaff) } });
}

export async function resultProofLink(tx: TenantTx, ctx: ServiceCtx, id: string) {
  const row = await findEntry(tx, id);
  if (!row?.proof_asset_reference_id) throw notFound();
  const signed = await createSignedAssetDownload(
    tx,
    getStorageProvider(),
    { tenantId: ctx.tenantId },
    {
      assetReferenceId: row.proof_asset_reference_id,
    },
  );
  return proofLinkResponseSchema.parse(signed);
}

export async function decideResult(tx: TenantTx, ctx: ServiceCtx, id: string, rawBody: unknown) {
  const body = decideResultBodySchema.parse(rawBody);
  const row = await findEntry(tx, id, true);
  if (!row || row.status === "WITHDRAWN") throw notFound();
  const note = body.note?.trim() || null;
  const status = body.decision === "approve" ? "APPROVED" : "DECLINED";
  if (body.decision === "unpublish" && row.status !== "APPROVED") {
    throw invalid("Only a result on the wall can be taken down.");
  }
  if (body.decision !== "unpublish" && row.status !== "PENDING") {
    throw invalid("This result has already been reviewed.");
  }
  await tx.$executeRaw`
    update results_wall_entries
    set status = ${status}, review_note = ${note}, reviewed_by_membership_id = ${ctx.actorMembershipId}::uuid,
        reviewed_at = now(), updated_at = now()
    where id = ${id}::uuid
  `;
  await notifyLearners(tx, ctx, {
    key: "learning.result_reviewed",
    occurrence: `${id}:${body.decision}`,
    membershipIds: [row.membership_id],
    variables: {
      headline: row.headline,
      outcome: body.decision === "approve" ? "is on the results wall" : "isn't on the results wall",
      message:
        body.decision === "approve"
          ? `Your result "${row.headline}" is on the results wall.${note ? ` ${note}` : ""}`
          : `Your result "${row.headline}" isn't on the results wall.${note ? ` ${note}` : " You can share it again with clearer proof."}`,
    },
    actionPath: "/my-results",
  });
  const updated = await findEntry(tx, id);
  if (!updated) throw notFound();
  return staffResultResponseSchema.parse({ data: toStaff(updated) });
}

/** The public wall: approved results, newest first, with counts per kind. */
export async function listPublicResults(tx: TenantTx, kind?: string) {
  const filterKind = kind && kind in RESULT_KIND_LABELS ? kind : null;
  const rows = await tx.$queryRawUnsafe<EntryRow[]>(
    `${SELECT} where e.status = 'APPROVED' and m.erased_at is null
       ${filterKind ? "and e.kind = $1" : ""}
     order by e.reviewed_at desc nulls last limit 120`,
    ...(filterKind ? [filterKind] : []),
  );
  const countRows = await tx.$queryRaw<Array<{ kind: string; n: bigint }>>`
    select kind, count(*)::bigint as n from results_wall_entries where status = 'APPROVED' group by kind
  `;
  return publicResultsResponseSchema.parse({
    data: {
      items: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        // The database column is plain text, so an unknown kind still gets a label.
        kindLabel: (RESULT_KIND_LABELS as Partial<Record<string, string>>)[row.kind] ?? "Result",
        headline: row.headline,
        story: row.story,
        achievedOn: dayOf(row.achieved_on),
        shownAs: shownNameOf(row.learner_name, row.name_display as NameDisplay),
        approvedAt: (row.reviewed_at ?? row.created_at).toISOString(),
      })),
      counts: Object.fromEntries(countRows.map((row) => [row.kind, Number(row.n)])),
    },
  });
}
