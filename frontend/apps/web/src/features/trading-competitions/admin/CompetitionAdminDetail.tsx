"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Award,
  Ban,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pencil,
  RefreshCw,
  Send,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { AdminConfirmDialog } from "../../../components/shells/admin/AdminConfirmDialog";
import { ClientApiError } from "../../../lib/client-api";
import { formatDateTime, formatNumber } from "../../../lib/format/academy-format";
import {
  alertErrorClassName,
  alertInfoClassName,
  outlineButtonClassName,
  panelBodyClassName,
  panelClassName,
  panelHeaderClassName,
  primaryButtonClassName,
} from "../../gamification/gamification-admin-shared";
import { manageDangerButtonClassName } from "../../admin/manage/manage-ui-shared";
import { changeCompetitionStatus, type CompetitionStatusAction } from "../competition-api";
import {
  ADMIN_STATUS_TONE,
  AWARD_LABELS,
  ENTRY_LABELS,
  RANKING_LABELS,
  STATUS_LABELS,
  dateRange,
  entryPrice,
  virtualMoney,
} from "../competition-format";
import type { AdminCompetition, AdminParticipant, AwardIssueSummary } from "../competition-types";
import { ruleLines } from "../learner/rules-summary";
import { AdminCompetitionHeader } from "./admin-header";
import { MarketPreviewPanel } from "./MarketPreviewPanel";
import { ParticipantsPanel } from "./ParticipantsPanel";
import { hintClassName } from "./settings-fields";

type ActionSpec = {
  action: CompetitionStatusAction;
  label: string;
  icon: LucideIcon;
  kind: "primary" | "outline" | "danger";
  /** Asked before running; recompute runs straight away. */
  confirm?: { title: string; description: string; confirmLabel: string; busyLabel: string };
};

const PUBLISH: ActionSpec = {
  action: "publish",
  label: "Publish",
  icon: Send,
  kind: "primary",
  confirm: {
    title: "Publish this competition?",
    description:
      "Learners can see it and join. Once it starts, its rules, dates and market are locked.",
    confirmLabel: "Publish",
    busyLabel: "Publishing",
  },
};
const UNPUBLISH: ActionSpec = {
  action: "unpublish",
  label: "Back to draft",
  icon: Undo2,
  kind: "outline",
  confirm: {
    title: "Move it back to draft?",
    description: "Learners can no longer see it until you publish it again.",
    confirmLabel: "Move to draft",
    busyLabel: "Moving",
  },
};
const RECOMPUTE: ActionSpec = {
  action: "recompute",
  label: "Update ranks now",
  icon: RefreshCw,
  kind: "outline",
};
const FINALISE: ActionSpec = {
  action: "finalise",
  label: "Confirm results",
  icon: CheckCircle2,
  kind: "primary",
  confirm: {
    title: "Confirm the results?",
    description:
      "The ranking becomes final and certificates and badges are issued to the winners. This can't be undone.",
    confirmLabel: "Confirm and issue awards",
    busyLabel: "Confirming",
  },
};
const ISSUE_AGAIN: ActionSpec = {
  action: "issue_awards",
  label: "Issue missing awards",
  icon: Award,
  kind: "outline",
  confirm: {
    title: "Issue missing awards?",
    description:
      "Tries again for any certificate or badge that wasn't issued. Awards already given are left as they are.",
    confirmLabel: "Issue missing awards",
    busyLabel: "Issuing",
  },
};
const CANCEL: ActionSpec = {
  action: "cancel",
  label: "Cancel competition",
  icon: Ban,
  kind: "danger",
  confirm: {
    title: "Cancel this competition?",
    description:
      "Trading stops and nobody is ranked. Paid entries are marked for refund on the payments screen. This can't be undone.",
    confirmLabel: "Cancel competition",
    busyLabel: "Cancelling",
  },
};

const ACTIONS: Record<AdminCompetition["status"], ActionSpec[]> = {
  draft: [PUBLISH, CANCEL],
  scheduled: [UNPUBLISH, CANCEL],
  live: [RECOMPUTE, CANCEL],
  review: [FINALISE, RECOMPUTE, CANCEL],
  final: [ISSUE_AGAIN],
  cancelled: [],
};

const BUTTON: Record<ActionSpec["kind"], string> = {
  primary: primaryButtonClassName,
  outline: outlineButtonClassName,
  danger: manageDangerButtonClassName,
};

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className={hintClassName}>{label}</dt>
      <dd className="m-0 mt-0.5 text-sm font-semibold tabular-nums text-[var(--admin-on-surface)]">
        {value}
      </dd>
    </div>
  );
}

function IssuedSummary({ issued }: { issued: AwardIssueSummary }) {
  return (
    <div
      role="status"
      className={issued.problems.length > 0 ? alertErrorClassName : alertInfoClassName}
    >
      <div className="flex flex-col gap-1">
        <p className="m-0 font-semibold">
          Issued {formatNumber(issued.certificates)} certificates and {formatNumber(issued.badges)}{" "}
          badges.
        </p>
        {issued.problems.length > 0 ? (
          <>
            <p className="m-0">
              These couldn't be issued. Fix the cause, then use Issue missing awards:
            </p>
            <ul className="m-0 list-disc pl-5">
              {issued.problems.map((problem) => (
                <li key={`${problem.participantId}-${problem.award}`}>
                  {problem.nickname}, {AWARD_LABELS[problem.award]}: {problem.problem}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}

export function CompetitionAdminDetail({
  initial,
  participants,
}: {
  initial: AdminCompetition;
  participants: AdminParticipant[];
}) {
  const router = useRouter();
  const [competition, setCompetition] = useState(initial);
  const [pending, setPending] = useState<ActionSpec | null>(null);
  const [running, setRunning] = useState<CompetitionStatusAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<AwardIssueSummary | null>(null);

  const { settings, status, counts } = competition;
  const run = async (spec: ActionSpec) => {
    setError(null);
    setRunning(spec.action);
    try {
      const result = await changeCompetitionStatus(competition.id, spec.action);
      setCompetition(result.data);
      setIssued(result.issued);
      setPending(null);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "That didn't work. Try again.");
    } finally {
      setRunning(null);
    }
  };

  const editable = status !== "final" && status !== "cancelled";
  // A competition people have joined can't go back to draft.
  const actions = ACTIONS[status].filter(
    (spec) => spec.action !== "unpublish" || counts.participants === 0,
  );

  return (
    <div className="flex flex-col gap-6">
      <AdminCompetitionHeader
        title={settings.title}
        back={{ href: "/admin/trading-competitions", label: "Trading competitions" }}
        meta={
          <>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ADMIN_STATUS_TONE[status]}`}
            >
              {STATUS_LABELS[status]}
            </span>
            <span className={hintClassName}>{dateRange(settings.startsAt, settings.endsAt)}</span>
          </>
        }
        actions={
          <>
            {status !== "draft" && status !== "cancelled" ? (
              <Link
                href={`/competitions/${competition.id}`}
                target="_blank"
                className={outlineButtonClassName}
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                Learner view
              </Link>
            ) : null}
            {editable ? (
              <Link
                href={`/admin/trading-competitions/${competition.id}/edit`}
                className={outlineButtonClassName}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit
              </Link>
            ) : null}
            {actions.map((spec) => {
              const Icon = spec.icon;
              return (
                <button
                  key={spec.action}
                  type="button"
                  className={BUTTON[spec.kind]}
                  disabled={running !== null}
                  onClick={() => {
                    if (spec.confirm) setPending(spec);
                    else void run(spec);
                  }}
                >
                  {running === spec.action && !spec.confirm ? (
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
                  ) : (
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  )}
                  {spec.label}
                </button>
              );
            })}
          </>
        }
      />

      {error && pending === null ? (
        <p role="alert" className={`m-0 ${alertErrorClassName}`}>
          {error}
        </p>
      ) : null}
      {issued ? <IssuedSummary issued={issued} /> : null}
      {status === "review" ? (
        <p className={`m-0 ${alertInfoClassName}`}>
          The competition has ended. Check flagged traders and mentor scores, then confirm the
          results to issue certificates and badges.
        </p>
      ) : null}

      <section aria-labelledby="overview" className={panelClassName}>
        <header className={panelHeaderClassName}>
          <h2 id="overview" className="m-0 text-base font-semibold text-[var(--admin-on-surface)]">
            Overview
          </h2>
        </header>
        <div className={`${panelBodyClassName} flex flex-col gap-5`}>
          <dl className="m-0 grid grid-cols-2 gap-5 sm:grid-cols-4 lg:grid-cols-6">
            <Fact label="Traders" value={formatNumber(counts.participants)} />
            <Fact
              label={
                status === "live"
                  ? "Trading now"
                  : status === "draft" || status === "scheduled"
                    ? "Ready to trade"
                    : "Finished"
              }
              value={formatNumber(counts.active)}
            />
            <Fact label="Flagged" value={formatNumber(counts.flagged)} />
            <Fact
              label="Entry"
              value={
                settings.entryType === "paid"
                  ? `Paid, ${entryPrice(settings)}`
                  : ENTRY_LABELS[settings.entryType]
              }
            />
            <Fact label="Starting balance" value={virtualMoney(settings.rules.startingBalance)} />
            <Fact label="Ranked by" value={RANKING_LABELS[settings.rankingMethod]} />
          </dl>
          <p className={`m-0 ${hintClassName}`}>
            {competition.resultsFinalisedAt
              ? `Results confirmed ${formatDateTime(competition.resultsFinalisedAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`
              : competition.resultsComputedAt
                ? `Ranks last worked out ${formatDateTime(competition.resultsComputedAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`
                : "Ranks haven't been worked out yet."}
          </p>
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-[var(--admin-primary)]">
              Rules learners see
            </summary>
            <ul className="m-0 mt-2 list-disc pl-5 text-sm text-[var(--admin-on-surface)]">
              {ruleLines(settings.rules).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        </div>
      </section>

      <ParticipantsPanel
        competitionId={competition.id}
        initial={participants}
        mentorReviews={settings.learning.mentorReviews}
        editable={editable}
        ended={status === "review" || status === "final" || status === "cancelled"}
        teams={settings.teams.enabled ? settings.teams.list : null}
      />

      <MarketPreviewPanel competitionId={competition.id} />

      <AdminConfirmDialog
        open={pending !== null}
        title={pending?.confirm?.title ?? ""}
        description={pending?.confirm?.description ?? ""}
        confirmLabel={pending?.confirm?.confirmLabel ?? ""}
        busyLabel={pending?.confirm?.busyLabel ?? ""}
        {...(pending ? { icon: pending.icon } : {})}
        tone={pending?.kind === "danger" ? "danger" : "primary"}
        busy={running !== null}
        error={pending ? error : null}
        onConfirm={() => {
          if (pending) void run(pending);
        }}
        onCancel={() => {
          setPending(null);
          setError(null);
        }}
      />
    </div>
  );
}
