"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type SyntheticEvent } from "react";
import { Loader2 } from "lucide-react";
import { ClientApiError, createClientUuid } from "../../../lib/client-api";
import { formatMoneyMinor } from "../../../lib/format/academy-settings";
import { openRazorpayCheckout } from "../../../lib/payments/razorpay-checkout";
import { joinCompetition, startCompetitionCheckout, type JoinInput } from "../competition-api";
import {
  ELIGIBILITY_MESSAGES,
  PARTICIPANT_STATUS_LABELS,
  ordinal,
  timeLeft,
} from "../competition-format";
import type { LearnerCompetitionDetail } from "../competition-types";

const inputClass =
  "h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25";
const primaryButton =
  "inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60";
const secondaryButton =
  "inline-flex h-11 w-full items-center justify-center rounded-lg border border-border px-5 text-sm font-semibold text-foreground hover:bg-muted";

function errorText(error: unknown): string {
  if (error instanceof ClientApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "That didn't work. Try again.";
}

function JoinedCard({ detail }: { detail: LearnerCompetitionDetail }) {
  const entry = detail.myEntry;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (detail.status !== "scheduled") return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [detail.status]);
  if (!entry) return null;
  const finished = detail.status === "review" || detail.status === "final";
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="m-0 text-xs font-semibold text-muted-foreground">Your nickname</p>
        <p className="m-0 mt-0.5 text-lg font-bold text-foreground">{entry.nickname}</p>
        {detail.teams ? (
          <p className="m-0 mt-1 text-sm text-foreground">
            {entry.teamKey ? (
              <>
                Team{" "}
                <span className="font-semibold">
                  {detail.teams.list.find((team) => team.key === entry.teamKey)?.name ?? "-"}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">The academy will place you in a team.</span>
            )}
          </p>
        ) : null}
        <p className="m-0 mt-1 text-sm text-muted-foreground">
          {/* Once it has ended, an account still marked as trading has simply finished. */}
          {finished && (entry.status === "active" || entry.status === "paused_for_day")
            ? "Finished"
            : PARTICIPANT_STATUS_LABELS[entry.status]}
          {entry.rank ? `, ${ordinal(entry.rank)} place` : ""}
        </p>
      </div>
      {detail.status === "scheduled" ? (
        <p className="m-0 rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
          Trading opens in{" "}
          <span className="font-bold tabular-nums">
            {timeLeft(Date.parse(detail.startsAt), now)}
          </span>
          . Read the rules below while you wait.
        </p>
      ) : null}
      {detail.status === "live" || detail.status === "scheduled" ? (
        <Link href={`/competitions/${detail.id}/trade`} prefetch={false} className={primaryButton}>
          Open trading room
        </Link>
      ) : null}
      {finished && detail.learning.personalReport ? (
        <Link href={`/competitions/${detail.id}/report`} prefetch={false} className={primaryButton}>
          See your report
        </Link>
      ) : null}
      <Link
        href={`/competitions/${detail.id}/leaderboard`}
        prefetch={false}
        className={secondaryButton}
      >
        Leaderboard
      </Link>
    </div>
  );
}

function ConfirmingPayment({ paid }: { paid: boolean }) {
  const router = useRouter();
  const [checks, setChecks] = useState(0);
  const limit = 15;
  useEffect(() => {
    if (!paid || checks >= limit) return;
    const timer = window.setTimeout(() => {
      setChecks((value) => value + 1);
      router.refresh();
    }, 4000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [paid, checks, router]);
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-sm text-foreground">{ELIGIBILITY_MESSAGES.payment_pending}</p>
      {checks >= limit ? (
        <p className="m-0 text-sm text-muted-foreground">
          This is taking longer than usual. Your payment is safe; check again in a few minutes, or
          contact the academy if your entry doesn't appear.
        </p>
      ) : (
        <p className="m-0 inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
          Checking…
        </p>
      )}
      <button
        type="button"
        className={secondaryButton}
        onClick={() => {
          router.refresh();
        }}
      >
        Check again
      </button>
    </div>
  );
}

function EntryForm({ detail }: { detail: LearnerCompetitionDetail }) {
  const router = useRouter();
  const formId = useId();
  const paying = detail.eligibility === "needs_purchase";
  const quiz = detail.rulesQuiz ?? [];
  const chooseTeam = detail.teams?.learnersChoose === true;
  const [nickname, setNickname] = useState("");
  const [teamKey, setTeamKey] = useState("");
  const [answers, setAnswers] = useState<Array<number | null>>(() => quiz.map(() => null));
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The same details reuse the same key, so a retry finds the order it already made.
  const attempt = useRef<{ body: string; key: string } | null>(null);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (quiz.length > 0 && answers.some((answer) => answer === null)) {
      setError("Answer every question about the rules.");
      return;
    }
    if (chooseTeam && !teamKey) {
      setError("Choose your team.");
      return;
    }
    const problem = joinProblem(nickname, accepted);
    if (problem) {
      setError(problem);
      return;
    }
    const parsed: { data: JoinInput } = {
      data: {
        nickname: nickname.trim(),
        acceptRules: true,
        ...(quiz.length > 0 ? { quizAnswers: answers.map((answer) => answer ?? 0) } : {}),
        ...(chooseTeam ? { teamKey } : {}),
      },
    };
    setBusy(true);
    try {
      if (!paying) {
        await joinCompetition(detail.id, parsed.data);
        router.push(`/competitions/${detail.id}/trade`);
        router.refresh();
        return;
      }
      const page = `${window.location.origin}/competitions/${detail.id}`;
      const body = {
        ...parsed.data,
        successUrl: `${page}?checkout=success`,
        cancelUrl: `${page}?checkout=cancelled`,
      };
      const serialized = JSON.stringify(body);
      if (attempt.current?.body !== serialized) {
        attempt.current = { body: serialized, key: `competition-checkout-${createClientUuid()}` };
      }
      const response = await startCompetitionCheckout(detail.id, body, attempt.current.key);
      if (response.data.checkoutUrl) {
        window.location.assign(response.data.checkoutUrl);
        return;
      }
      if (response.data.clientCheckout) {
        await openRazorpayCheckout(response.data.clientCheckout, body.successUrl);
        return;
      }
      setError("Payments aren't set up for this academy yet. Contact the academy.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)} noValidate>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
        Nickname on the leaderboard
        <input
          className={inputClass}
          value={nickname}
          maxLength={30}
          autoComplete="off"
          onChange={(event) => {
            setNickname(event.target.value);
          }}
          aria-describedby={`${formId}-nick-help`}
        />
        <span id={`${formId}-nick-help`} className="text-xs font-normal text-muted-foreground">
          Other traders see this name. You can't change it later.
        </span>
      </label>

      {chooseTeam && detail.teams ? (
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 p-0 text-sm font-medium text-foreground">Your team</legend>
          <div className="flex flex-col gap-2">
            {detail.teams.list.map((team) => (
              <label
                key={team.key}
                className="flex items-center justify-between gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm text-foreground has-[:checked]:border-primary has-[:checked]:bg-primary/5"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <input
                    type="radio"
                    name={`${formId}-team`}
                    className="accent-[var(--color-primary)]"
                    checked={teamKey === team.key}
                    onChange={() => {
                      setTeamKey(team.key);
                    }}
                  />
                  <span className="truncate">{team.name}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {team.members === 1 ? "1 trader" : `${String(team.members)} traders`}
                </span>
              </label>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">
            Pick the team or batch the academy put you in. You can&apos;t change it later.
          </span>
        </fieldset>
      ) : null}

      {quiz.length > 0 ? (
        <div className="flex flex-col gap-4">
          <p className="m-0 text-sm font-semibold text-foreground">
            Three quick questions about the rules
          </p>
          {quiz.map((question, questionIndex) => (
            <fieldset key={question.question} className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1 p-0 text-sm text-foreground">{question.question}</legend>
              {question.options.map((option, optionIndex) => (
                <label
                  key={option}
                  className="flex items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm text-foreground has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input
                    type="radio"
                    name={`${formId}-q${String(questionIndex)}`}
                    className="mt-0.5 accent-[var(--color-primary)]"
                    checked={answers[questionIndex] === optionIndex}
                    onChange={() => {
                      setAnswers((current) =>
                        current.map((value, index) =>
                          index === questionIndex ? optionIndex : value,
                        ),
                      );
                    }}
                  />
                  {option}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      ) : null}

      <label className="flex items-start gap-2.5 text-sm text-foreground">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]"
          checked={accepted}
          onChange={(event) => {
            setAccepted(event.target.checked);
          }}
        />
        <span>
          I&apos;ve read the rules and agree to them. I understand this is an educational
          competition with virtual money{paying ? ", and the entry fee is for taking part" : ""}.
        </span>
      </label>

      {error ? (
        <p role="alert" className="m-0 text-sm text-destructive-text">
          {error}
        </p>
      ) : null}

      <button type="submit" className={primaryButton} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
        {paying && detail.priceCents !== null
          ? `Pay ${formatMoneyMinor(detail.priceCents, detail.currency)} and join`
          : "Join competition"}
      </button>
      {paying ? (
        <p className="m-0 text-xs text-muted-foreground">
          Any tax is added at checkout. Your entry is made as soon as the payment is confirmed.
        </p>
      ) : null}
    </form>
  );
}

/**
 * The join rules (joinCompetitionBodySchema) checked here without loading the
 * schema and zod into the competition page; the server checks them again.
 */
function joinProblem(nickname: string, accepted: boolean): string | null {
  const name = nickname.trim();
  if (name.length < 2) return "Use at least 2 characters.";
  if (name.length > 30) return "Keep your nickname under 30 characters.";
  if (!/^[\p{L}\p{N} _.-]+$/u.test(name)) {
    return "Use letters, numbers, spaces, dots, dashes or underscores.";
  }
  if (!accepted) return "Accept the rules to join.";
  return null;
}

export function JoinPanel({
  detail,
  checkout,
}: {
  detail: LearnerCompetitionDetail;
  checkout: "success" | "cancelled" | null;
}) {
  const { eligibility } = detail;
  let body;
  if (eligibility === "joined") {
    body = <JoinedCard detail={detail} />;
  } else if (
    eligibility === "payment_pending" ||
    (checkout === "success" && eligibility === "needs_purchase")
  ) {
    body = <ConfirmingPayment paid={checkout === "success" || eligibility === "payment_pending"} />;
  } else if (eligibility === "can_join" || eligibility === "needs_purchase") {
    body = <EntryForm detail={detail} />;
  } else {
    body = <p className="m-0 text-sm text-foreground">{ELIGIBILITY_MESSAGES[eligibility]}</p>;
  }
  return (
    <aside
      aria-label="Your entry"
      className="rounded-2xl border border-border bg-card p-5 sm:p-6 lg:sticky lg:top-6"
    >
      <h2 className="m-0 mb-4 text-lg font-bold text-foreground">
        {eligibility === "joined" ? "Your entry" : "Join this competition"}
      </h2>
      {checkout === "cancelled" && eligibility === "needs_purchase" ? (
        <p className="m-0 mb-4 rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
          The payment was cancelled. Nothing was charged.
        </p>
      ) : null}
      {body}
    </aside>
  );
}
