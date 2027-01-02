import { Users } from "lucide-react";
import { formatNumber } from "../../../lib/format/academy-format";
import { TEAM_RANKING_LABELS, ordinal } from "../competition-format";
import type { Leaderboard } from "../competition-types";

type Teams = NonNullable<Leaderboard["teams"]>;

function average(value: number | null): string {
  return value === null ? "-" : formatNumber(value, { maximumFractionDigits: 2 });
}

/**
 * Team standings above the individual leaderboard. Teams are ranked on their
 * members' average, so the table shows how many members count, not totals.
 */
export function TeamStandings({ teams, final }: { teams: Teams; final: boolean }) {
  const discipline = teams.ranking === "average_discipline";
  const winners = final
    ? teams.rows.filter((team) => team.place !== null && team.place <= teams.podiumPlaces)
    : [];
  return (
    <section aria-labelledby="team-standings" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="team-standings" className="m-0 text-lg font-bold text-foreground">
          Team standings
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          Ranked by {TEAM_RANKING_LABELS[teams.ranking].toLowerCase()} of ranked members.
        </p>
      </div>

      {winners.length > 0 ? (
        <ol className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Team podium">
          {winners.map((team) => (
            <li
              key={team.key}
              className="inline-flex items-center gap-2 rounded-full bg-warning/20 px-3 py-1.5 text-sm font-semibold text-warning-text"
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              {ordinal(team.place ?? 1)} {team.name}
            </li>
          ))}
        </ol>
      ) : null}

      <div className="relative overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-3 pl-5 font-medium">
                Place
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Team
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                <abbr
                  title="Members whose results count, out of everyone on the team"
                  className="no-underline"
                >
                  Counted
                </abbr>
              </th>
              <th
                scope="col"
                className={`px-4 py-3 text-right font-medium ${discipline ? "" : "pr-5"}`}
              >
                Average score
              </th>
              {discipline ? (
                <th scope="col" className="px-4 py-3 pr-5 text-right font-medium">
                  Average discipline
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {teams.rows.map((team) => (
              <tr
                key={team.key}
                className={`border-t border-border ${team.isMine ? "bg-primary/5 font-semibold" : ""}`}
                aria-current={team.isMine ? "true" : undefined}
              >
                <td className="px-4 py-3 pl-5 font-bold text-foreground">
                  {team.place === null ? "-" : String(team.place)}
                </td>
                <td className="px-4 py-3 text-foreground">
                  {team.name}
                  {team.isMine ? " (your team)" : ""}
                  {team.place === null ? (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {team.counted < teams.minMembers
                        ? `Needs ${formatNumber(teams.minMembers)} ranked ${teams.minMembers === 1 ? "member" : "members"}`
                        : "Placed once the competition ends"}
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-right text-foreground">
                  {formatNumber(team.counted)} of {formatNumber(team.members)}
                </td>
                <td className={`px-4 py-3 text-right text-foreground ${discipline ? "" : "pr-5"}`}>
                  {average(team.averageScore)}
                </td>
                {discipline ? (
                  <td className="px-4 py-3 pr-5 text-right text-foreground">
                    {average(team.averageDiscipline)}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
