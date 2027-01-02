"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, Flag, Loader2, Search } from "lucide-react";
import { ClientApiError } from "../../../lib/client-api";
import { formatDateTime, formatNumber } from "../../../lib/format/academy-format";
import {
  alertErrorClassName,
  fieldClassName,
  labelClassName,
  outlineButtonClassName,
  panelClassName,
  panelHeaderClassName,
  primaryButtonClassName,
} from "../../gamification/gamification-admin-shared";
import { manageDangerButtonClassName } from "../../admin/manage/manage-ui-shared";
import { reviewParticipant, type ParticipantReviewInput } from "../competition-api";
import {
  ADMIN_FINDING_LEVEL_TONE,
  FINDING_LABELS,
  FINDING_LEVEL_LABELS,
  PARTICIPANT_STATUS_LABELS,
  awardTitle,
  plainPercent,
  signedPercent,
  virtualMoney,
} from "../competition-format";
import type { AdminParticipant } from "../competition-types";
import { Select, Toggle, hintClassName } from "./settings-fields";

type Team = { key: string; name: string };

type Filter = "all" | "ranked" | "flagged" | "removed";

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "ranked", label: "Ranked" },
  { value: "flagged", label: "Flagged" },
  { value: "removed", label: "Removed or disqualified" },
];

function errorText(error: unknown) {
  return error instanceof ClientApiError ? error.message : "That didn't save. Try again.";
}

function ReviewPanel({
  competitionId,
  participant,
  mentorReviews,
  editable,
  teams,
  onSaved,
}: {
  competitionId: string;
  participant: AdminParticipant;
  mentorReviews: boolean;
  editable: boolean;
  teams: Team[] | null;
  onSaved: (next: AdminParticipant) => void;
}) {
  const [flagged, setFlagged] = useState(participant.flaggedForReview);
  const [teamKey, setTeamKey] = useState(participant.teamKey ?? "");
  const [reviewNote, setReviewNote] = useState(participant.reviewNote ?? "");
  const [judgedScore, setJudgedScore] = useState(
    participant.judgedScore === null ? "" : String(participant.judgedScore),
  );
  const [judgedNote, setJudgedNote] = useState(participant.judgedNote ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "disqualify" | "reinstate" | null>(null);

  const run = async (kind: "save" | "disqualify" | "reinstate") => {
    setError(null);
    let input: ParticipantReviewInput;
    if (kind === "disqualify") {
      if (!reason.trim()) {
        setError("Give a reason. The learner sees it.");
        return;
      }
      input = { disqualify: { reason: reason.trim() } };
    } else if (kind === "reinstate") {
      input = { reinstate: true };
    } else {
      const score = judgedScore.trim() === "" ? null : Number(judgedScore);
      if (score !== null && (!Number.isFinite(score) || score < 0 || score > 100)) {
        setError("The mentor score is a number from 0 to 100.");
        return;
      }
      input = {
        flaggedForReview: flagged,
        reviewNote: reviewNote.trim() || null,
        ...(mentorReviews ? { judgedScore: score, judgedNote: judgedNote.trim() || null } : {}),
        ...(teams && teamKey !== (participant.teamKey ?? "") ? { teamKey: teamKey || null } : {}),
      };
    }
    setBusy(kind);
    try {
      const result = await reviewParticipant(competitionId, participant.id, input);
      onSaved(result.data);
      if (kind === "disqualify") setReason("");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  const metrics = participant.metrics;
  return (
    <div className="grid gap-6 bg-[var(--admin-surface-low)] px-5 py-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-5">
        {metrics ? (
          <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
            {(
              [
                ["Equity", virtualMoney(metrics.finalEquity)],
                ["Return", signedPercent(metrics.returnPercent)],
                ["Drawdown", plainPercent(metrics.maxDrawdownPercent, 2)],
                ["Closed trades", formatNumber(metrics.closedTrades)],
                ["Win rate", metrics.winRate === null ? "-" : plainPercent(metrics.winRate, 0)],
                ["Trading days", formatNumber(metrics.tradingDays)],
                ["Consistency", `${formatNumber(Math.round(metrics.consistencyScore))} / 100`],
                ["Rule breaks", formatNumber(metrics.ruleBreaks)],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className={hintClassName}>{label}</dt>
                <dd className="m-0 font-semibold tabular-nums text-[var(--admin-on-surface)]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className={`m-0 ${hintClassName}`}>
            No results yet. They appear after the ranks are worked out.
          </p>
        )}

        {participant.qualificationReasons.length > 0 ? (
          <div>
            <p className="m-0 text-sm font-semibold text-[var(--admin-on-surface)]">
              Not qualified because
            </p>
            <ul className="m-0 mt-1 list-disc pl-5 text-sm text-[var(--admin-on-surface-variant)]">
              {participant.qualificationReasons.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {participant.behaviour ? (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-sm font-semibold text-[var(--admin-on-surface)]">
              Behaviour
              {participant.behaviour.disciplineScore !== null
                ? `, discipline ${formatNumber(Math.round(participant.behaviour.disciplineScore))} / 100`
                : ""}
            </p>
            <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
              {participant.behaviour.findings.map((finding) => (
                <li
                  key={finding.key}
                  className="rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--admin-on-surface)]">
                      {FINDING_LABELS[finding.key]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ADMIN_FINDING_LEVEL_TONE[finding.level]}`}
                    >
                      {FINDING_LEVEL_LABELS[finding.level]}
                    </span>
                  </div>
                  <p className={`m-0 mt-1 ${hintClassName}`}>{finding.summary}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div>
          <p className="m-0 text-sm font-semibold text-[var(--admin-on-surface)]">Reflection</p>
          <p className="m-0 mt-1 whitespace-pre-line text-sm text-[var(--admin-on-surface-variant)]">
            {participant.reflection ?? "Not written yet."}
          </p>
        </div>

        {participant.awards.length > 0 ? (
          <div>
            <p className="m-0 text-sm font-semibold text-[var(--admin-on-surface)]">Awards</p>
            <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0 text-sm text-[var(--admin-on-surface)]">
              {participant.awards.map((award) => (
                <li key={`${award.key}-${String(award.place)}`}>
                  {awardTitle(award.key, award.place)}
                  <span className={hintClassName}>
                    {" "}
                    {award.certificateId ? "Certificate issued" : "No certificate yet"},{" "}
                    {award.badgeAwardId ? "badge given" : "no badge"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-4">
        {teams ? (
          <Select
            label="Team"
            value={teamKey}
            disabled={!editable}
            options={[
              { value: "", label: "No team" },
              ...teams.map((team) => ({ value: team.key, label: team.name })),
            ]}
            hint="Moving a trader changes their team's average from the next refresh."
            onChange={setTeamKey}
          />
        ) : null}
        <Toggle
          label="Flag for review"
          hint="Flagged entries are listed first until you clear the flag."
          checked={flagged}
          disabled={!editable}
          onChange={setFlagged}
        />
        <label className="flex flex-col gap-1.5">
          <span className={labelClassName}>Private review note</span>
          <textarea
            className={`${fieldClassName} min-h-20`}
            maxLength={4000}
            value={reviewNote}
            disabled={!editable}
            onChange={(event) => {
              setReviewNote(event.target.value);
            }}
          />
        </label>
        {mentorReviews ? (
          <>
            <label className="flex flex-col gap-1.5">
              <span className={labelClassName}>Mentor score (0 to 100)</span>
              <input
                className={`${fieldClassName} tabular-nums`}
                inputMode="decimal"
                value={judgedScore}
                disabled={!editable}
                onChange={(event) => {
                  setJudgedScore(event.target.value);
                }}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={labelClassName}>Mentor feedback</span>
              <textarea
                className={`${fieldClassName} min-h-20`}
                maxLength={4000}
                value={judgedNote}
                disabled={!editable}
                onChange={(event) => {
                  setJudgedNote(event.target.value);
                }}
              />
            </label>
          </>
        ) : null}
        <button
          type="button"
          className={`${primaryButtonClassName} w-fit`}
          disabled={!editable || busy !== null}
          onClick={() => void run("save")}
        >
          {busy === "save" ? (
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
          ) : null}
          Save changes
        </button>

        <div className="mt-2 flex flex-col gap-2 border-t border-[var(--admin-border)] pt-4">
          {participant.status === "disqualified" ? (
            <>
              <p className="m-0 text-sm text-[var(--admin-on-surface)]">
                Disqualified: {participant.disqualifiedReason ?? "no reason given"}
              </p>
              <button
                type="button"
                className={`${outlineButtonClassName} w-fit`}
                disabled={!editable || busy !== null}
                onClick={() => void run("reinstate")}
              >
                {busy === "reinstate" ? (
                  <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
                ) : null}
                Reinstate
              </button>
            </>
          ) : (
            <>
              <label className="flex flex-col gap-1.5">
                <span className={labelClassName}>Reason to disqualify</span>
                <input
                  className={fieldClassName}
                  maxLength={1000}
                  value={reason}
                  disabled={!editable}
                  placeholder="For example: traded from two accounts"
                  onChange={(event) => {
                    setReason(event.target.value);
                  }}
                />
              </label>
              <button
                type="button"
                className={`${manageDangerButtonClassName} w-fit`}
                disabled={!editable || busy !== null || !reason.trim()}
                onClick={() => void run("disqualify")}
              >
                {busy === "disqualify" ? (
                  <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
                ) : null}
                Disqualify
              </button>
            </>
          )}
        </div>
        {!editable ? (
          <p className={`m-0 ${hintClassName}`}>Results are confirmed, so reviews are read only.</p>
        ) : null}
        {error ? (
          <p role="alert" className={`m-0 ${alertErrorClassName}`}>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ParticipantsPanel({
  competitionId,
  initial,
  mentorReviews,
  editable,
  ended,
  teams = null,
}: {
  competitionId: string;
  initial: AdminParticipant[];
  mentorReviews: boolean;
  /** False once results are final or the competition is cancelled. */
  editable: boolean;
  /** True once trading is over (review, final or cancelled). */
  ended: boolean;
  /** The teams, in a team competition. */
  teams?: Team[] | null;
}) {
  const teamNames = new Map((teams ?? []).map((team) => [team.key, team.name]));
  const [participants, setParticipants] = useState(initial);
  const [lastInitial, setLastInitial] = useState(initial);
  if (initial !== lastInitial) {
    // Fresh data from the server (after a status change): take it.
    setLastInitial(initial);
    setParticipants(initial);
  }
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return participants
      .filter((p) => {
        if (filter === "ranked") return p.rank !== null;
        if (filter === "flagged") return p.flaggedForReview;
        if (filter === "removed")
          return p.status === "removed_from_ranking" || p.status === "disqualified";
        return true;
      })
      .filter(
        (p) =>
          !needle ||
          p.nickname.toLowerCase().includes(needle) ||
          (p.displayName ?? "").toLowerCase().includes(needle),
      )
      .sort((a, b) => {
        if (a.flaggedForReview !== b.flaggedForReview) return a.flaggedForReview ? -1 : 1;
        return (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER);
      });
  }, [participants, filter, query]);

  const replace = (next: AdminParticipant) => {
    setParticipants((current) => current.map((p) => (p.id === next.id ? next : p)));
  };

  return (
    <section aria-labelledby="participants" className={panelClassName}>
      <header className={panelHeaderClassName}>
        <div>
          <h2
            id="participants"
            className="m-0 text-base font-semibold text-[var(--admin-on-surface)]"
          >
            Traders
          </h2>
          <p className={`m-0 mt-0.5 ${hintClassName}`}>
            {formatNumber(participants.length)} joined. Open a row to review it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="radiogroup"
            aria-label="Show"
            className="inline-flex flex-wrap gap-1 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] p-1"
          >
            {FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={filter === option.value}
                onClick={() => {
                  setFilter(option.value);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                  filter === option.value
                    ? "bg-[var(--admin-surface-high)] text-[var(--admin-on-surface)]"
                    : "text-[var(--admin-on-surface-variant)] hover:text-[var(--admin-on-surface)]"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <label className="relative">
            <span className="sr-only">Search traders</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-on-surface-variant)]"
              aria-hidden="true"
            />
            <input
              type="search"
              className={`${fieldClassName} w-52 py-2 pl-9`}
              placeholder="Search by name"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
          </label>
        </div>
      </header>
      {shown.length === 0 ? (
        <p className={`m-0 px-5 py-8 text-center ${hintClassName}`}>
          {participants.length === 0 ? "Nobody has joined yet." : "No traders match."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-[var(--admin-border)] text-left text-xs font-semibold text-[var(--admin-on-surface-variant)]">
                <th scope="col" className="px-5 py-2.5">
                  Place
                </th>
                <th scope="col" className="px-3 py-2.5">
                  Trader
                </th>
                {teams ? (
                  <th scope="col" className="px-3 py-2.5">
                    Team
                  </th>
                ) : null}
                <th scope="col" className="px-3 py-2.5">
                  Status
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Return
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Drawdown
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Trades
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Score
                </th>
                <th scope="col" className="px-3 py-2.5">
                  Last trade
                </th>
                <th scope="col" className="px-5 py-2.5">
                  <span className="sr-only">Review</span>
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {shown.map((p) => {
                const expanded = open === p.id;
                return (
                  <Fragment key={p.id}>
                    <tr className="border-b border-[var(--admin-border)] text-[var(--admin-on-surface)]">
                      <td className="px-5 py-3 font-semibold">{p.rank ?? "-"}</td>
                      <td className="px-3 py-3">
                        <span className="flex items-center gap-1.5 font-semibold">
                          {p.flaggedForReview ? (
                            <Flag
                              className="h-3.5 w-3.5 text-[var(--admin-warning)]"
                              aria-label="Flagged"
                            />
                          ) : null}
                          {p.nickname}
                        </span>
                        {p.displayName ? (
                          <span className={`block ${hintClassName}`}>{p.displayName}</span>
                        ) : null}
                      </td>
                      {teams ? (
                        <td className="px-3 py-3">
                          {p.teamKey && teamNames.has(p.teamKey) ? (
                            teamNames.get(p.teamKey)
                          ) : (
                            <span className="text-[var(--admin-warning)]">No team</span>
                          )}
                        </td>
                      ) : null}
                      <td className="px-3 py-3">
                        {ended && (p.status === "active" || p.status === "paused_for_day")
                          ? "Finished"
                          : PARTICIPANT_STATUS_LABELS[p.status]}
                        {p.qualified === false ? (
                          <span className={`block ${hintClassName}`}>Not qualified</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {signedPercent(p.metrics?.returnPercent ?? null)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {plainPercent(p.metrics?.maxDrawdownPercent ?? null, 2)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {p.metrics ? formatNumber(p.metrics.closedTrades) : "-"}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {p.score === null
                          ? "-"
                          : formatNumber(p.score, { maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-3 py-3 text-[var(--admin-on-surface-variant)]">
                        {p.lastTradedAt
                          ? formatDateTime(p.lastTradedAt, {
                              day: "numeric",
                              month: "short",
                              hour: "numeric",
                              minute: "2-digit",
                            })
                          : "-"}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={`review-${p.id}`}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[var(--admin-primary)] hover:bg-[var(--admin-surface-high)]"
                          onClick={() => {
                            setOpen(expanded ? null : p.id);
                          }}
                        >
                          Review
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
                            aria-hidden="true"
                          />
                        </button>
                      </td>
                    </tr>
                    {expanded ? (
                      <tr id={`review-${p.id}`} className="border-b border-[var(--admin-border)]">
                        <td colSpan={teams ? 10 : 9} className="p-0">
                          <ReviewPanel
                            competitionId={competitionId}
                            participant={p}
                            mentorReviews={mentorReviews}
                            editable={editable}
                            teams={teams}
                            onSaved={replace}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
