import { ArticleMarkdown } from "../../lessons/article-markdown";
import { formatNumber } from "../../../lib/format/academy-format";
import {
  AWARD_LABELS,
  RANKING_EXPLAINERS,
  RANKING_LABELS,
  STATUS_LABELS,
  STATUS_TONE,
  TIE_BREAK_LABELS,
  dateRange,
  entryPrice,
  ordinal,
  price,
  virtualMoney,
} from "../competition-format";
import type { LearnerCompetitionDetail } from "../competition-types";
import { Podium } from "./Podium";
import { marketHoursLine, qualificationLines, ruleLines } from "./rules-summary";

function awardLines(detail: LearnerCompetitionDetail): string[] {
  const { awards } = detail;
  const lines: string[] = [];
  const places = Array.from({ length: awards.podiumPlaces }, (_, index) => ordinal(index + 1));
  lines.push(`Podium: ${places.join(", ")} place.`);
  if (awards.meritThroughPlace !== null) {
    lines.push(
      `Merit: ${ordinal(awards.podiumPlaces + 1)} to ${ordinal(awards.meritThroughPlace)} place.`,
    );
  }
  const specials = (
    [
      ["bestRiskManager", "best_risk_manager"],
      ["mostConsistent", "most_consistent"],
      ["bestJournal", "best_journal"],
      ["mostImproved", "most_improved"],
      ["rulePerfect", "rule_perfect"],
    ] as const
  )
    .filter(([setting]) => awards[setting])
    .map(([, key]) => AWARD_LABELS[key]);
  if (specials.length > 0) lines.push(`Special awards: ${specials.join(", ")}.`);
  if (awards.participation) {
    lines.push(
      detail.learning.reflectionRequired
        ? "Participation award for everyone who finishes and writes a reflection."
        : "Participation award for everyone who finishes.",
    );
  }
  return lines;
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted px-4 py-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="m-0 mt-1 text-base font-bold tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

function ListSection({ title, lines }: { title: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="m-0 text-lg font-bold text-foreground">{title}</h2>
      <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed text-foreground marker:text-muted-foreground">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

export function CompetitionOverview({ detail }: { detail: LearnerCompetitionDetail }) {
  const hasCertificate =
    detail.awards.winnerCertificateTemplateId !== null ||
    detail.awards.participationCertificateTemplateId !== null;
  const hasBadge = Object.values(detail.awards.badgeIds).some((badge) => badge !== null);
  return (
    <div className="flex flex-col gap-8">
      {detail.coverImageUrl ? (
        <img
          src={detail.coverImageUrl}
          alt=""
          className="max-h-64 w-full rounded-2xl object-cover"
        />
      ) : null}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[detail.status]}`}
          >
            {STATUS_LABELS[detail.status]}
          </span>
          <span className="text-sm font-semibold text-muted-foreground">{entryPrice(detail)}</span>
          <span className="text-sm text-muted-foreground">
            {dateRange(detail.startsAt, detail.endsAt)}
          </span>
        </div>
        {detail.summary ? (
          <p className="m-0 max-w-[65ch] text-base leading-relaxed text-foreground">
            {detail.summary}
          </p>
        ) : null}
      </div>

      {detail.podium.length > 0 ? (
        <section aria-labelledby="overview-podium" className="flex flex-col gap-3">
          <h2 id="overview-podium" className="m-0 text-lg font-bold text-foreground">
            Podium
          </h2>
          <Podium places={detail.podium} headingId="overview-podium" />
        </section>
      ) : null}

      <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Fact
          label="Starting balance (virtual)"
          value={virtualMoney(detail.rules.startingBalance)}
        />
        <Fact label="Leverage" value={`1:${formatNumber(detail.rules.leverage)}`} />
        <Fact label="Spread" value={`$${price(detail.spread)}`} />
        <Fact label="Traders" value={formatNumber(detail.participants)} />
      </dl>

      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
        <h2 className="m-0 text-lg font-bold text-foreground">How you're ranked</h2>
        <p className="m-0 text-sm font-semibold text-foreground">
          {RANKING_LABELS[detail.rankingMethod]}
        </p>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">
          {RANKING_EXPLAINERS[detail.rankingMethod]} Ties:{" "}
          {TIE_BREAK_LABELS[detail.tieBreak].toLowerCase()}.
        </p>
      </section>

      {detail.teams ? (
        <section
          aria-labelledby="overview-teams"
          className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5"
        >
          <h2 id="overview-teams" className="m-0 text-lg font-bold text-foreground">
            Teams
          </h2>
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">
            Teams are ranked on the{" "}
            {detail.teams.ranking === "average_score"
              ? "average score"
              : "average discipline score"}{" "}
            of their ranked members, never on total profit, so team size doesn&apos;t decide it. A
            team needs {formatNumber(detail.teams.minMembers)} ranked{" "}
            {detail.teams.minMembers === 1 ? "member" : "members"} to get a place. Every member of
            the top {formatNumber(detail.teams.podiumPlaces)}{" "}
            {detail.teams.podiumPlaces === 1 ? "team" : "teams"} gets the team podium award.
          </p>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {detail.teams.list.map((team) => (
              <li
                key={team.key}
                className="rounded-full border border-border bg-background px-3 py-1 text-sm text-foreground"
              >
                {team.name}
                <span className="text-muted-foreground">
                  {" "}
                  · {team.members === 1 ? "1 trader" : `${formatNumber(team.members)} traders`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {detail.description ? (
        <section className="flex flex-col gap-3">
          <h2 className="m-0 text-lg font-bold text-foreground">About this competition</h2>
          <div className="max-w-[70ch] text-sm leading-relaxed text-foreground">
            <ArticleMarkdown text={detail.description} />
          </div>
        </section>
      ) : null}

      <ListSection
        title="The market"
        lines={[
          "XAU/USD (gold) on a simulated market. Prices are generated for this competition, so nobody can know them in advance.",
          marketHoursLine(detail.marketHours),
          detail.lateJoining
            ? "You can still join after it starts, while registration is open."
            : "Join before it starts: late entries aren't allowed.",
        ]}
      />
      <ListSection title="Trading rules" lines={ruleLines(detail.rules)} />
      <ListSection
        title="To appear in the final ranking"
        lines={qualificationLines(detail.qualification)}
      />
      <ListSection
        title="Recognition"
        lines={[
          ...awardLines(detail),
          hasCertificate || hasBadge
            ? `Awards come with ${[hasCertificate ? "a certificate" : null, hasBadge ? "a badge" : null].filter(Boolean).join(" and ")}. No money prizes.`
            : "No money prizes: this competition is about learning.",
        ]}
      />
      <ListSection
        title="Learning"
        lines={[
          detail.learning.personalReport
            ? "After it ends you get a personal report on your trading behaviour and discipline."
            : "",
          detail.learning.mentorReviews ? "Mentors from the academy review the entries." : "",
          detail.learning.reflectionRequired
            ? "Write a short reflection at the end to complete your entry."
            : "",
          detail.reviewHours > 0
            ? `Results are checked for ${formatNumber(detail.reviewHours)} hours before they're final.`
            : "",
        ].filter(Boolean)}
      />
      {detail.learning.kickoffUrl || detail.learning.debriefUrl ? (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 text-lg font-bold text-foreground">Sessions</h2>
          <div className="flex flex-wrap gap-3 text-sm">
            {detail.learning.kickoffUrl ? (
              <a
                href={detail.learning.kickoffUrl}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-primary hover:underline"
              >
                Kickoff session
              </a>
            ) : null}
            {detail.learning.debriefUrl ? (
              <a
                href={detail.learning.debriefUrl}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-primary hover:underline"
              >
                Debrief session
              </a>
            ) : null}
          </div>
        </section>
      ) : null}
      {detail.entryType === "paid" && detail.refundPolicy ? (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 text-lg font-bold text-foreground">Refunds</h2>
          <p className="m-0 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            {detail.refundPolicy}
          </p>
        </section>
      ) : null}
      <p className="m-0 text-xs text-muted-foreground">
        You must be at least {formatNumber(detail.minAge)} to take part. All money in this
        competition is virtual.
      </p>
    </div>
  );
}
