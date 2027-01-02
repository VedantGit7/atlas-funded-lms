import type { TenantTx } from "@atlas/db";
import { isCertificateFeatureEnabled } from "./certificate-feature-flags";
import { CERTIFICATE_RECIPIENT_NAME_MISSING } from "./certificate.errors";
import { issueCertificate } from "./certificate.service";
import { courseCertificateIssuanceRepository } from "./course-certificate-issuance.repository";
import { parseLearningPathCertificateSettings } from "./learning-path-certificates-settings";

/**
 * The master certificate (competitor plan #14): a certificate for finishing a
 * whole learning path, on top of each course's own. The path's Studio
 * settings turn it on and pick the design; it prints the learner's average
 * best score on the path's tests when it has any (plan #15).
 */

const SYSTEM_ACTOR_MEMBERSHIP_ID = "00000000-0000-0000-0000-000000000000";

export type PathCertificateOutcome =
  | { status: "issued"; certificateId: string }
  | { status: "already_issued"; certificateId: string }
  | { status: "skipped"; reason: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function loadPath(tx: TenantTx, pathId: string) {
  const rows = await tx.$queryRaw<
    Array<{ id: string; title: string; status: string; metadata_json: unknown }>
  >`
    select id::text, title, status::text, metadata_json
    from learning_paths
    where id = ${pathId}::uuid and deleted_at is null
    limit 1
  `;
  return rows[0] ?? null;
}

async function findIssued(
  tx: TenantTx,
  args: { tenantId: string; membershipId: string; pathId: string },
): Promise<string | null> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    select id::text
    from certificates
    where tenant_id = ${args.tenantId}::uuid
      and membership_id = ${args.membershipId}::uuid
      and status = 'issued'
      and metadata_json->'source'->>'type' = 'learning_path'
      and metadata_json->'source'->>'id' = ${args.pathId}
    limit 1
  `;
  return rows[0]?.id ?? null;
}

/** The learner's average best score on the path's test steps, or null without any. */
async function pathTestScore(
  tx: TenantTx,
  args: { tenantId: string; membershipId: string; pathId: string },
): Promise<number | null> {
  const rows = await tx.$queryRaw<Array<{ best: unknown }>>`
    select max(a.score_pct) as best
    from path_steps ps
    inner join attempts a
      on a.assessment_id = ps.ref_id::uuid
     and a.membership_id = ${args.membershipId}::uuid
     and a.tenant_id = ${args.tenantId}::uuid
     and a.status = 'GRADED'
     and a.score_pct is not null
    where ps.path_id = ${args.pathId}::uuid
      and ps.step_type = 'assessment'
      and ps.ref_id is not null
    group by ps.id
  `;
  const bests = rows.map((row) => Number(row.best)).filter((value) => Number.isFinite(value));
  if (bests.length === 0) return null;
  return Math.round(bests.reduce((sum, value) => sum + value, 0) / bests.length);
}

export async function maybeIssueLearningPathCertificate(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  args: { pathId: string; membershipId: string },
): Promise<PathCertificateOutcome> {
  if (!isCertificateFeatureEnabled("learningPathCerts")) {
    return { status: "skipped", reason: "FEATURE_OFF" };
  }
  const path = await loadPath(tx, args.pathId);
  if (!path || path.status !== "PUBLISHED") return { status: "skipped", reason: "PATH_NOT_FOUND" };

  const metadata = asRecord(path.metadata_json);
  const settings = parseLearningPathCertificateSettings(asRecord(metadata?.["tags"]));
  if (!settings.enabled) return { status: "skipped", reason: "CERTIFICATES_DISABLED" };

  const existing = await findIssued(tx, { tenantId: ctx.tenantId, ...args });
  if (existing) return { status: "already_issued", certificateId: existing };

  const templateId = await courseCertificateIssuanceRepository.resolveIssueTemplateId(
    tx,
    ctx.tenantId,
    settings.templateId,
  );
  if (!templateId) return { status: "skipped", reason: "TEMPLATE_MISSING" };

  const score = await pathTestScore(tx, { tenantId: ctx.tenantId, ...args });
  try {
    const issued = await issueCertificate(
      tx,
      {
        tenantId: ctx.tenantId,
        actorMembershipId: SYSTEM_ACTOR_MEMBERSHIP_ID,
        requestId: ctx.requestId,
      },
      {
        templateId,
        recipientMembershipId: args.membershipId,
        source: { type: "learning_path", id: args.pathId },
        achievementTitle: path.title,
        ...(settings.validityDays != null ? { validityDays: settings.validityDays } : {}),
        ...(score != null ? { score } : {}),
      },
      `path-certificate:${args.pathId}:${args.membershipId}`,
    );
    return { status: "issued", certificateId: issued.data.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "ISSUE_FAILED";
    // Held, not lost: saving a name issues it (issueHeldPathCertificates).
    if (message === CERTIFICATE_RECIPIENT_NAME_MISSING) {
      return { status: "skipped", reason: "RECIPIENT_NAME_MISSING" };
    }
    return { status: "skipped", reason: `ISSUE_FAILED:${message}` };
  }
}
