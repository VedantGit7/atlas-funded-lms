import { describe, expect, it } from "vitest";
import {
  rankTeams,
  type TeamMember,
} from "@atlas/api-server/trading-competitions/engine/team-ranking";
import { achievementTitle } from "@atlas/api-server/trading-competitions/trading-competitions.awards";
import {
  competitionSettingsSchema,
  settingsFromTemplate,
} from "@atlas/api-server/trading-competitions/trading-competitions.schemas";

const TEAMS = [
  { key: "batch_a", name: "Batch A" },
  { key: "batch_b", name: "Batch B" },
  { key: "batch_c", name: "Batch C" },
];

const member = (
  teamKey: string | null,
  score: number | null,
  disciplineScore: number | null = null,
  ranked = true,
): TeamMember => ({ teamKey, ranked, score, disciplineScore });

describe("team ranking", () => {
  it("ranks teams on their members' average, so a bigger team does not win by size", () => {
    const standings = rankTeams(
      TEAMS,
      [
        member("batch_a", 80),
        member("batch_a", 60),
        member("batch_b", 50),
        member("batch_b", 50),
        member("batch_b", 50),
        member("batch_b", 50),
        member("batch_c", 90),
      ],
      "average_score",
      2,
    );
    expect(standings.map((team) => [team.key, team.place, team.averageScore])).toEqual([
      ["batch_a", 1, 70],
      ["batch_b", 2, 50],
      // Only one ranked member: listed, not placed.
      ["batch_c", null, 90],
    ]);
    expect(standings[1]).toMatchObject({ members: 4, counted: 4 });
  });

  it("counts only ranked members and can rank on discipline", () => {
    const standings = rankTeams(
      TEAMS.slice(0, 2),
      [
        member("batch_a", 90, 40),
        member("batch_a", 10, 95, false),
        member("batch_b", 20, 85),
        member(null, 99, 99),
      ],
      "average_discipline",
      1,
    );
    expect(standings.map((team) => [team.key, team.place, team.averageDiscipline])).toEqual([
      ["batch_b", 1, 85],
      ["batch_a", 2, 40],
    ]);
    expect(standings[1]).toMatchObject({ members: 2, counted: 1 });
  });

  it("shares a place when the average and the number counted match", () => {
    const standings = rankTeams(
      TEAMS.slice(0, 2),
      [member("batch_a", 50), member("batch_b", 50)],
      "average_score",
      1,
    );
    expect(standings.map((team) => team.place)).toEqual([1, 1]);
  });

  it("checks the team set-up and words the team certificate", () => {
    const base = settingsFromTemplate("classroom", {
      title: "Batch cup",
      startsAt: "2027-02-01T09:00:00.000Z",
    });
    expect(competitionSettingsSchema.parse(base).teams.enabled).toBe(false);
    const oneTeam = competitionSettingsSchema.safeParse({
      ...base,
      teams: {
        enabled: true,
        list: [{ key: "batch_a", name: "Batch A" }],
        learnersChoose: true,
        minMembers: 2,
        ranking: "average_score",
        podiumPlaces: 3,
      },
    });
    expect(oneTeam.success).toBe(false);
    const sameName = competitionSettingsSchema.safeParse({
      ...base,
      teams: {
        enabled: true,
        list: [
          { key: "batch_a", name: "Batch A" },
          { key: "batch_b", name: "batch a" },
        ],
        learnersChoose: true,
        minMembers: 2,
        ranking: "average_score",
        podiumPlaces: 3,
      },
    });
    expect(sameName.success).toBe(false);
    expect(achievementTitle("Batch cup", "team_podium", 1, "Batch A")).toBe(
      "Batch cup · 1st place team, Batch A",
    );
  });
});
