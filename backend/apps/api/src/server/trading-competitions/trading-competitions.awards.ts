import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import type { z } from "zod";
import { issueCertificate } from "../certificates/certificate.service";
import { awardBadgeForAchievement } from "../gamification/gamification.service";
import { tradingCompetitionsRepository as repository } from "./trading-competitions.repository";
import type {
  AWARD_KEY_VALUES,
  CompetitionSettings,
  awardIssueSummarySchema,
} from "./trading-competitions.schemas";

/**
 * Issuing each award's certificate and badge once the academy confirms the
 * results. Every award is issued on its own: one that fails (no published
 * certificate design, no name on the learner's profile, a badge switched off)
 * is reported back to the admin and left for "Issue awards again", and never
 * stops the others or the results. Running it again issues only what is
 * still missing.
 */

type AwardKey = (typeof AWARD_KEY_VALUES)[number];
type AdminCtx = { tenantId: string; actorMembershipId: string; requestId: string };
type IssueSummary = z.output<typeof awardIssueSummarySchema>;

const AWARD_TITLES: Record<Exclude<AwardKey, "podium" | "merit" | "team_podium">, string> = {
  best_risk_manager: "Best risk manager",
  most_consistent: "Most consistent trader",
  best_journal: "Best trade journal",
  most_improved: "Most improved",
  rule_perfect: "Followed every rule",
  participation: "Participant",
};

export function ordinal(place: number): string {
  const tens = place % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[place % 10] ?? "th");
  return `${String(place)}${suffix}`;
}

/**
 * What the certificate prints where a course title would go, such as
 * "Gold sprint · 1st place", or "Gold sprint · 1st place team, Batch A".
 */
export function achievementTitle(
  competitionTitle: string,
  key: AwardKey,
  place: number | null,
  teamName: string | null = null,
): string {
  const award =
    key === "podium" || key === "merit"
      ? `${ordinal(place ?? 1)} place`
      : key === "team_podium"
        ? `${ordinal(place ?? 1)} place team${teamName ? `, ${teamName}` : ""}`
        : AWARD_TITLES[key];
  return `${competitionTitle} · ${award}`;
}

function problemOf(error: unknown): string {
  if (error instanceof AtlasHttpError) return error.message;
  return "It could not be issued. Try again, and contact support if it keeps failing.";
}

/** Runs one step inside a savepoint, so a failure leaves the rest of the transaction usable. */
async function isolated<T>(
  tx: TenantTx,
  step: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  await tx.$executeRawUnsafe("SAVEPOINT trading_competition_award");
  try {
    const value = await step();
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT trading_competition_award");
    return { ok: true, value };
  } catch (error) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT trading_competition_award");
    return { ok: false, error };
  }
}

/** The certificate design an award is printed on, or null when the admin picked none. */
export function certificateTemplateFor(
  key: string,
  settings: Pick<CompetitionSettings, "awards">,
): string | null {
  return key === "participation"
    ? settings.awards.participationCertificateTemplateId
    : settings.awards.winnerCertificateTemplateId;
}

export async function issueAwards(
  tx: TenantTx,
  ctx: AdminCtx,
  competitionId: string,
  settings: CompetitionSettings,
): Promise<IssueSummary> {
  const summary: IssueSummary = { certificates: 0, badges: 0, problems: [] };
  const awards = await repository.listAwardsToIssue(tx, competitionId);
  for (const award of awards) {
    const key = award.award_key as AwardKey;
    const problem = (text: string) =>
      summary.problems.push({
        participantId: award.participant_id,
        nickname: award.nickname,
        award: key,
        problem: text,
      });

    const templateId = certificateTemplateFor(key, settings);
    if (templateId && !award.certificate_id) {
      const result = await isolated(tx, () =>
        issueCertificate(
          tx,
          ctx,
          {
            templateId,
            recipientMembershipId: award.membership_id,
            source: { type: "trading_competition", id: competitionId },
            achievementTitle: achievementTitle(
              settings.title,
              key,
              award.place,
              settings.teams.list.find((team) => team.key === award.team_key)?.name ?? null,
            ),
          },
          `trading-competition-award:${award.id}:certificate`,
        ),
      );
      if (result.ok) {
        await repository.setAwardCertificate(tx, award.id, result.value.data.id);
        summary.certificates += 1;
      } else {
        problem(`Certificate: ${problemOf(result.error)}`);
      }
    }

    const badgeId = settings.awards.badgeIds[key];
    if (badgeId && !award.badge_award_id) {
      const result = await isolated(tx, () =>
        awardBadgeForAchievement(tx, ctx, { badgeId, membershipId: award.membership_id }),
      );
      if (result.ok && result.value) {
        await repository.setAwardBadge(tx, award.id, result.value.badgeAwardId);
        summary.badges += 1;
      } else {
        problem(
          result.ok
            ? "Badge: this badge is switched off or was deleted."
            : `Badge: ${problemOf(result.error)}`,
        );
      }
    }
  }
  return summary;
}
