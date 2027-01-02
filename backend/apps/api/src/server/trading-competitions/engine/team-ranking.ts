/**
 * Team standings for a team competition (migration 140). A team is ranked on
 * the average of its ranked members, never on total profit, so a bigger team
 * or one lucky trader cannot carry it. Teams with fewer ranked members than
 * the academy's minimum are listed but not placed.
 */

export type TeamRanking = "average_score" | "average_discipline";

export type TeamMember = {
  teamKey: string | null;
  /** Counted only when the trader is ranked (qualified and not removed). */
  ranked: boolean;
  score: number | null;
  disciplineScore: number | null;
};

export type TeamStanding = {
  key: string;
  name: string;
  place: number | null;
  /** Everyone on the team, ranked or not. */
  members: number;
  /** Members whose results count towards the team. */
  counted: number;
  averageScore: number | null;
  averageDiscipline: number | null;
};

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
}

export function rankTeams(
  teams: ReadonlyArray<{ key: string; name: string }>,
  members: ReadonlyArray<TeamMember>,
  ranking: TeamRanking,
  minMembers: number,
): TeamStanding[] {
  const standings = teams.map((team) => {
    const mine = members.filter((member) => member.teamKey === team.key);
    const counted = mine.filter((member) => member.ranked);
    return {
      key: team.key,
      name: team.name,
      place: null as number | null,
      members: mine.length,
      counted: counted.length,
      averageScore: mean(
        counted.flatMap((member) => (member.score === null ? [] : [member.score])),
      ),
      averageDiscipline: mean(
        counted.flatMap((member) =>
          member.disciplineScore === null ? [] : [member.disciplineScore],
        ),
      ),
    };
  });
  const valueOf = (standing: TeamStanding) =>
    ranking === "average_score" ? standing.averageScore : standing.averageDiscipline;
  const placed = standings
    .filter((standing) => standing.counted >= minMembers && valueOf(standing) !== null)
    .sort(
      (a, b) =>
        (valueOf(b) ?? 0) - (valueOf(a) ?? 0) ||
        b.counted - a.counted ||
        a.name.localeCompare(b.name),
    );
  placed.forEach((standing, index) => {
    const previous = placed[index - 1];
    // Same average and the same number of counted members share a place.
    standing.place =
      previous !== undefined &&
      valueOf(previous) === valueOf(standing) &&
      previous.counted === standing.counted
        ? previous.place
        : index + 1;
  });
  const waiting = standings
    .filter((standing) => standing.place === null)
    .sort((a, b) => b.counted - a.counted || a.name.localeCompare(b.name));
  return [...placed, ...waiting];
}
