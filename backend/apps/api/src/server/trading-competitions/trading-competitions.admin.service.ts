import { randomBytes } from "node:crypto";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import { validateClock, wallTimeOf } from "./engine/market-clock";
import { newMarketSeed } from "./engine/simulated-market";
import { issueAwards } from "./trading-competitions.awards";
import { markCancelledCompetitionRefunds } from "./trading-competitions.fulfilment";
import { clockWindows, engineRules, newStoredAccount } from "./trading-competitions.market";
import {
  tradingCompetitionsRepository as repository,
  type CompetitionRow,
  type AwardRow,
  type CountsRow,
  type ParticipantRow,
} from "./trading-competitions.repository";
import {
  computeResults,
  decideAwards,
  effectiveStatus,
  marketFor,
  rowSettings,
  withCurrentStatus,
} from "./trading-competitions.results";
import type {
  CompetitionSettings,
  adminCompetitionListResponseSchema,
  adminCompetitionResponseSchema,
  competitionStatusResponseSchema,
  adminParticipantListResponseSchema,
  adminParticipantResponseSchema,
  adminParticipantReviewBodySchema,
  adminParticipantSchema,
  competitionStatusActionBodySchema,
  marketPreviewResponseSchema,
} from "./trading-competitions.schemas";
import type { z } from "zod";

/**
 * The admin side of trading competitions: create and edit a competition with
 * every setting, publish it, review entries, and confirm the results. The
 * market seed never leaves the server.
 */

type AdminCtx = { tenantId: string; actorMembershipId: string; requestId: string };

function notFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Competition not found.",
  });
}

function conflict(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 409, message });
}

function invalid(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

function audit(
  tx: TenantTx,
  ctx: AdminCtx,
  entry: { action: string; targetType: string; targetId: string; before: unknown; after: unknown },
) {
  return auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: entry.action,
      target: { type: entry.targetType, id: entry.targetId },
      before: entry.before,
      after: entry.after,
      reason: null,
      metadata: {},
    },
  );
}

function checkClock(settings: CompetitionSettings): void {
  const problems = validateClock({
    startsAt: new Date(settings.startsAt),
    endsAt: new Date(settings.endsAt),
    hours: settings.marketHours,
  });
  if (problems.length > 0) throw invalid(problems.join(" "));
}

function toAdminCompetition(
  row: CompetitionRow,
  counts: CountsRow,
): z.output<typeof adminCompetitionResponseSchema>["data"] {
  return {
    id: row.id,
    status: row.status,
    settings: rowSettings(row),
    counts,
    resultsComputedAt: row.results_computed_at?.toISOString() ?? null,
    resultsFinalisedAt: row.results_finalised_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function loadCurrent(tx: TenantTx, id: string, lock = false): Promise<CompetitionRow> {
  const row = await repository.findCompetition(tx, id, lock);
  if (!row) throw notFound();
  return withCurrentStatus(tx, row, new Date());
}

export async function listCompetitionsForAdmin(
  tx: TenantTx,
): Promise<z.output<typeof adminCompetitionListResponseSchema>> {
  const now = new Date();
  const rows = await repository.listCompetitions(tx);
  const items = [];
  for (const row of rows) {
    const current = await withCurrentStatus(tx, row, now);
    items.push({
      id: row.id,
      title: row.title,
      status: current.status,
      entryType: row.entry_type,
      priceCents: row.price_cents,
      currency: row.currency,
      startsAt: row.starts_at.toISOString(),
      endsAt: row.ends_at.toISOString(),
      counts: { participants: row.participants, active: row.active, flagged: row.flagged },
    });
  }
  return { data: { items } };
}

export async function createCompetition(
  tx: TenantTx,
  ctx: AdminCtx,
  settings: CompetitionSettings,
): Promise<z.output<typeof adminCompetitionResponseSchema>> {
  checkClock(settings);
  const seed = newMarketSeed((size) => randomBytes(size));
  const id = await repository.insertCompetition(
    tx,
    ctx.tenantId,
    ctx.actorMembershipId,
    settings,
    seed,
  );
  const row = await repository.findCompetition(tx, id);
  if (!row) throw notFound();
  const result = toAdminCompetition(row, { participants: 0, active: 0, flagged: 0 });
  await audit(tx, ctx, {
    action: "trading_competition.created",
    targetType: "trading_competition",
    targetId: id,
    before: null,
    after: result,
  });
  return { data: result };
}

export async function getCompetitionForAdmin(
  tx: TenantTx,
  id: string,
): Promise<z.output<typeof adminCompetitionResponseSchema>> {
  const row = await loadCurrent(tx, id);
  return { data: toAdminCompetition(row, await repository.counts(tx, id)) };
}

/**
 * Saves the whole settings set. Drafts and scheduled competitions can change
 * anything. Once a competition has started, prices have been seen and trades
 * placed, so only its wording, picture and awards can change. Teams can be
 * renamed and added, but a team that has members is never taken away.
 */
export async function updateCompetition(
  tx: TenantTx,
  ctx: AdminCtx,
  id: string,
  settings: CompetitionSettings,
): Promise<z.output<typeof adminCompetitionResponseSchema>> {
  const row = await loadCurrent(tx, id, true);
  const before = rowSettings(row);
  if (row.status === "final" || row.status === "cancelled") {
    throw conflict("This competition is closed and can no longer be changed.");
  }
  let next = settings;
  if (row.status === "live" || row.status === "review") {
    next = {
      ...before,
      title: settings.title,
      summary: settings.summary,
      description: settings.description,
      coverImageUrl: settings.coverImageUrl,
      awards: settings.awards,
      leaderboard: {
        ...before.leaderboard,
        columns: settings.leaderboard.columns,
        names: settings.leaderboard.names,
      },
      learning: {
        ...before.learning,
        kickoffUrl: settings.learning.kickoffUrl,
        debriefUrl: settings.learning.debriefUrl,
      },
      refundPolicy: settings.refundPolicy,
      teams: before.teams.enabled
        ? {
            ...before.teams,
            podiumPlaces: settings.teams.podiumPlaces,
            list: [
              ...before.teams.list.map(
                (team) => settings.teams.list.find((item) => item.key === team.key) ?? team,
              ),
              ...settings.teams.list.filter(
                (item) => !before.teams.list.some((team) => team.key === item.key),
              ),
            ],
          }
        : before.teams,
    };
  } else {
    checkClock(next);
    const counts = await repository.counts(tx, id);
    if (counts.participants > 0 && next.entryType !== before.entryType) {
      throw conflict("Learners have already joined, so the entry type can no longer change.");
    }
  }
  if (next.teams.enabled) {
    const members = await repository.teamCounts(tx, id);
    const removed = [...members.keys()].filter(
      (key) => !next.teams.list.some((team) => team.key === key),
    );
    if (removed.length > 0) {
      throw conflict("A team you removed still has members. Move them to another team first.");
    }
  }
  await repository.updateCompetition(tx, id, next);
  if (row.status === "scheduled") {
    // Learners who joined early get an account under the new rules and balance.
    await repository.resetWaitingAccounts(tx, id, newStoredAccount(engineRules(next), 0, 0));
  }
  const fresh = await loadCurrent(tx, id);
  const result = toAdminCompetition(fresh, await repository.counts(tx, id));
  await audit(tx, ctx, {
    action: "trading_competition.updated",
    targetType: "trading_competition",
    targetId: id,
    before,
    after: result.settings,
  });
  return { data: result };
}

export async function changeCompetitionStatus(
  tx: TenantTx,
  ctx: AdminCtx,
  id: string,
  input: z.output<typeof competitionStatusActionBodySchema>,
): Promise<z.output<typeof competitionStatusResponseSchema>> {
  const now = new Date();
  const row = await loadCurrent(tx, id, true);
  const before = row.status;
  let issued: z.output<typeof competitionStatusResponseSchema>["issued"] = null;
  let refundsFlagged = 0;
  switch (input.action) {
    case "publish": {
      if (row.status !== "draft") throw conflict("Only a draft can be published.");
      if (row.ends_at <= now)
        throw invalid("This competition's end date has passed. Change the dates first.");
      checkClock(rowSettings(row));
      await repository.setStatus(tx, id, "scheduled");
      await withCurrentStatus(tx, { ...row, status: "scheduled" }, now);
      break;
    }
    case "unpublish": {
      if (row.status !== "scheduled")
        throw conflict("Only a competition that has not started can go back to draft.");
      const counts = await repository.counts(tx, id);
      if (counts.participants > 0)
        throw conflict("Learners have joined, so it can no longer go back to draft.");
      await repository.setStatus(tx, id, "draft");
      break;
    }
    case "cancel": {
      if (row.status === "final" || row.status === "cancelled")
        throw conflict("This competition is already closed.");
      await repository.setStatus(tx, id, "cancelled");
      // Paid entries are marked for refund; refunds are never sent automatically.
      refundsFlagged = await markCancelledCompetitionRefunds(tx, ctx, id);
      break;
    }
    case "recompute": {
      if (row.status !== "live" && row.status !== "review") {
        throw conflict("Results can be worked out while a competition runs or is in review.");
      }
      await computeResults(tx, ctx.tenantId, row, now);
      break;
    }
    case "finalise": {
      if (row.status !== "review")
        throw conflict("Results can be confirmed once the competition has ended.");
      const settings = rowSettings(row);
      const entries = await computeResults(tx, ctx.tenantId, row, now);
      const awards = await decideAwards(tx, row, settings, entries);
      await repository.replaceAwards(tx, ctx.tenantId, id, awards);
      await repository.setStatus(tx, id, "final", ctx.actorMembershipId);
      issued = await issueAwards(tx, ctx, id, settings);
      break;
    }
    case "issue_awards": {
      if (row.status !== "final")
        throw conflict("Awards are issued once the results are confirmed.");
      issued = await issueAwards(tx, ctx, id, rowSettings(row));
      break;
    }
  }
  const fresh = await loadCurrent(tx, id);
  const result = toAdminCompetition(fresh, await repository.counts(tx, id));
  await audit(tx, ctx, {
    action: `trading_competition.${input.action}`,
    targetType: "trading_competition",
    targetId: id,
    before: { status: before },
    after: {
      status: fresh.status,
      ...(issued
        ? {
            certificates: issued.certificates,
            badges: issued.badges,
            problems: issued.problems.length,
          }
        : {}),
      ...(refundsFlagged > 0 ? { refundsFlagged } : {}),
    },
  });
  return { data: result, issued };
}

/**
 * The whole generated market in coarse candles, so the admin can check the
 * scenario plan before publishing. Admins do not compete, so seeing the path
 * does not spoil anything; learners never get this.
 */
export async function previewMarket(
  tx: TenantTx,
  id: string,
): Promise<z.output<typeof marketPreviewResponseSchema>> {
  const row = await loadCurrent(tx, id);
  const settings = rowSettings(row);
  const market = marketFor(row, settings);
  const totalMinutes = market.market.totalMinutes;
  const bucketMinutes = Math.max(1, Math.ceil(totalMinutes / 600));
  const candles = [];
  for (let start = 0; start < totalMinutes; start += bucketMinutes) {
    const group = market.market.candlesBetween(start, start + bucketMinutes);
    const first = group[0];
    const last = group.at(-1);
    if (!first || !last) continue;
    candles.push({
      t: wallTimeOf(market.windows, start * 60) ?? row.starts_at.getTime(),
      o: first.open,
      h: Math.max(...group.map((candle) => candle.high)),
      l: Math.min(...group.map((candle) => candle.low)),
      c: last.close,
    });
  }
  const timeline = market.market.timeline().map((segment) => ({
    kind: segment.kind,
    startsAt: wallTimeOf(market.windows, segment.startMinute * 60) ?? row.starts_at.getTime(),
    endsAt: wallTimeOf(market.windows, segment.endMinute * 60) ?? row.ends_at.getTime(),
  }));
  return { data: { bucketMinutes, candles, timeline, totalMarketMinutes: totalMinutes } };
}

function toAdminParticipant(
  row: ParticipantRow,
  awards: AwardRow[],
): z.output<typeof adminParticipantSchema> {
  const reasons = Array.isArray(row.qualification_reasons)
    ? row.qualification_reasons.filter((reason): reason is string => typeof reason === "string")
    : [];
  return {
    id: row.id,
    membershipId: row.membership_id,
    nickname: row.nickname,
    displayName: row.display_name,
    status: row.status,
    entrySource: row.entry_source,
    joinedAt: row.joined_at.toISOString(),
    lastTradedAt: row.last_traded_at?.toISOString() ?? null,
    rank: row.rank,
    score: row.score,
    qualified: row.qualified,
    qualificationReasons: reasons,
    metrics: (row.metrics ?? null) as z.output<typeof adminParticipantSchema>["metrics"],
    behaviour: (row.behaviour_report ?? null) as z.output<
      typeof adminParticipantSchema
    >["behaviour"],
    judgedScore: row.judged_score,
    judgedNote: row.judged_note,
    reflection: row.reflection,
    flaggedForReview: row.flagged_for_review,
    reviewNote: row.review_note,
    disqualifiedReason: row.disqualified_reason,
    teamKey: row.team_key,
    awards: awards
      .filter((award) => award.participant_id === row.id)
      .map((award) => ({
        key: award.award_key as z.output<typeof adminParticipantSchema>["awards"][number]["key"],
        place: award.place,
        certificateId: award.certificate_id,
        badgeAwardId: award.badge_award_id,
      })),
  };
}

export async function listParticipantsForAdmin(
  tx: TenantTx,
  competitionId: string,
): Promise<z.output<typeof adminParticipantListResponseSchema>> {
  await loadCurrent(tx, competitionId);
  const rows = await repository.listParticipants(tx, competitionId);
  const awards = await repository.listAwards(tx, competitionId);
  return { data: { items: rows.map((row) => toAdminParticipant(row, awards)) } };
}

/** Flags, notes, mentor scores and disqualification, while the competition runs or is in review. */
export async function reviewParticipant(
  tx: TenantTx,
  ctx: AdminCtx,
  competitionId: string,
  participantId: string,
  input: z.output<typeof adminParticipantReviewBodySchema>,
): Promise<z.output<typeof adminParticipantResponseSchema>> {
  const row = await loadCurrent(tx, competitionId);
  if (row.status === "final" || row.status === "cancelled") {
    throw conflict("The results are confirmed, so entries can no longer change.");
  }
  const participant = await repository.findParticipant(tx, competitionId, participantId);
  if (!participant)
    throw new AtlasHttpError({
      code: "PERMISSION_DENIED",
      status: 404,
      message: "Entry not found.",
    });
  if (input.disqualify && input.reinstate) throw invalid("Choose either disqualify or reinstate.");
  if (input.teamKey !== undefined && input.teamKey !== null) {
    const teams = rowSettings(row).teams;
    if (!teams.enabled || !teams.list.some((team) => team.key === input.teamKey)) {
      throw invalid("Choose one of this competition's teams.");
    }
  }
  let status: ParticipantRow["status"] | undefined;
  let disqualifiedReason: string | null | undefined;
  if (input.disqualify) {
    status = "disqualified";
    disqualifiedReason = input.disqualify.reason;
  } else if (input.reinstate) {
    if (participant.status !== "disqualified") throw conflict("This entry is not disqualified.");
    const engineStatus = participant.account_state.engine.status;
    status = effectiveStatus(row, new Date()) === "scheduled" ? "registered" : engineStatus;
    disqualifiedReason = null;
  }
  await repository.updateReview(tx, participantId, {
    flaggedForReview: input.flaggedForReview,
    reviewNote: input.reviewNote,
    judgedScore: input.judgedScore,
    judgedNote: input.judgedNote,
    status,
    disqualifiedReason,
    teamKey: input.teamKey,
  });
  const fresh = await repository.findParticipant(tx, competitionId, participantId);
  if (!fresh)
    throw new AtlasHttpError({
      code: "PERMISSION_DENIED",
      status: 404,
      message: "Entry not found.",
    });
  const awards = await repository.listAwards(tx, competitionId);
  const result = toAdminParticipant(fresh, awards);
  await audit(tx, ctx, {
    action: input.disqualify
      ? "trading_competition.participant_disqualified"
      : input.reinstate
        ? "trading_competition.participant_reinstated"
        : "trading_competition.participant_reviewed",
    targetType: "trading_competition_participant",
    targetId: participantId,
    before: toAdminParticipant(participant, awards),
    after: result,
  });
  return { data: result };
}

export { clockWindows };
