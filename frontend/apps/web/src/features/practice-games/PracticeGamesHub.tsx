import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { PracticeGamesResponse } from "./practice-games-api";
import { PRACTICE_GAME_CONFIGS, countLabel } from "./practice-games-config";

/**
 * Studio › Practice games (owner, 11 Dec 2026): one tile per game. Picking a
 * game opens its template and upload; questions go live there straight away.
 */
export function PracticeGamesHub({ data }: { data: PracticeGamesResponse["data"] }) {
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2" role="list">
      {PRACTICE_GAME_CONFIGS.map((config) => {
        const summary = data.games.find((entry) => entry.game === config.game);
        const live = summary?.liveQuestionCount ?? 0;
        const sets = summary?.setCount ?? 0;
        const Icon = config.icon;
        return (
          <li key={config.game}>
            <Link
              href={`/studio/practice-games/${config.game}`}
              className="group flex h-full flex-col gap-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-5 shadow-sm transition-[border-color,box-shadow] duration-200 hover:border-[var(--admin-primary)] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]/40"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--admin-primary-container)_55%,var(--admin-surface))] text-[var(--admin-primary)]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[var(--admin-on-surface)]">
                    {config.name}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--admin-on-surface-variant)]">
                    {config.summary}
                  </p>
                </div>
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--admin-border)] pt-3 text-sm">
                <span className="tabular-nums text-[var(--admin-on-surface-variant)]">
                  {live > 0 ? (
                    <>
                      <span className="font-semibold text-[var(--admin-on-surface)]">
                        {countLabel(live, config.rowNoun)}
                      </span>{" "}
                      live in {countLabel(sets, { one: "set", many: "sets" })}
                    </>
                  ) : sets > 0 ? (
                    `${countLabel(sets, { one: "set", many: "sets" })}, none live`
                  ) : (
                    "No questions yet"
                  )}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--admin-primary)]">
                  Add questions
                  <ArrowRight
                    className="h-4 w-4 transition-transform motion-safe:group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
