import { describe, expect, it } from "vitest";
import { RANKING_METHODS, TIE_BREAKS } from "@atlas/api-server/trading-competitions/engine/ranking";
import { SCENARIO_KINDS } from "@atlas/api-server/trading-competitions/engine/simulated-market";
import { DEFAULT_RULES } from "@atlas/api-server/trading-competitions/engine/trading-engine";
import { buildRulesQuiz } from "@atlas/api-server/trading-competitions/trading-competitions.learner.service";
import {
  engineRules,
  fitScenarios,
} from "@atlas/api-server/trading-competitions/trading-competitions.market";
import {
  COMPETITION_TEMPLATE_KEYS,
  RANKING_METHOD_VALUES,
  SCENARIO_KIND_VALUES,
  TIE_BREAK_VALUES,
  competitionSettingsSchema,
  joinCompetitionBodySchema,
  settingsFromTemplate,
  suggestedScenarios,
} from "@atlas/api-server/trading-competitions/trading-competitions.schemas";

/**
 * The API's lists are written out in the schema file (it is copied to the
 * frontend and can't import the engine), so this keeps the two in step.
 */

const startsAt = "2027-02-01T09:00:00.000Z";

describe("trading competition settings", () => {
  it("lists the same scenarios, ranking methods and tie-breaks as the engine", () => {
    expect([...SCENARIO_KIND_VALUES].sort()).toEqual([...SCENARIO_KINDS].sort());
    expect([...RANKING_METHOD_VALUES].sort()).toEqual([...RANKING_METHODS].sort());
    expect([...TIE_BREAK_VALUES].sort()).toEqual([...TIE_BREAKS].sort());
  });

  it("gives every engine rule a setting", () => {
    const settings = competitionSettingsSchema.parse(
      settingsFromTemplate("beginner", { title: "T", startsAt }),
    );
    expect(Object.keys(engineRules(settings)).sort()).toEqual(Object.keys(DEFAULT_RULES).sort());
  });

  it.each(COMPETITION_TEMPLATE_KEYS)("builds valid settings from the %s template", (key) => {
    const settings = competitionSettingsSchema.parse(
      settingsFromTemplate(key, { title: "Gold", startsAt }),
    );
    const minutes = settings.market.scenarios.reduce((sum, scenario) => sum + scenario.minutes, 0);
    const days = (Date.parse(settings.endsAt) - Date.parse(settings.startsAt)) / 86_400_000;
    expect(minutes).toBe(days * 1440);
  });

  it("refuses settings that contradict each other", () => {
    const base = settingsFromTemplate("beginner", { title: "Gold", startsAt });
    const messages = (change: Record<string, unknown>) => {
      const result = competitionSettingsSchema.safeParse({ ...base, ...change });
      return result.success ? [] : result.error.issues.map((issue) => issue.message);
    };
    expect(messages({ endsAt: base.startsAt })).toContain(
      "The competition must end after it starts.",
    );
    expect(messages({ entryType: "paid" })).toContain(
      "Set a price and currency for a paid competition.",
    );
    expect(messages({ priceCents: 100, currency: "USD" })).toContain(
      "Only paid competitions have a price.",
    );
    expect(messages({ entryType: "included" })).toContain(
      "Choose at least one course or plan that includes this competition.",
    );
    expect(messages({ rankingMethod: "judged" })).toContain(
      "Turn on mentor reviews to rank by mentor scores.",
    );
    expect(messages({ entryType: "paid", priceCents: 49_900, currency: "INR" })).toEqual([]);
  });

  it("fills or trims the scenario plan to the market hours", () => {
    expect(fitScenarios([{ kind: "crash", minutes: 30, strength: 1 }], 100)).toEqual([
      { kind: "crash", minutes: 30, strength: 1 },
      { kind: "normal", minutes: 70 },
    ]);
    expect(
      fitScenarios(
        [
          { kind: "uptrend", minutes: 60, strength: 1 },
          { kind: "spike", minutes: 60, strength: 2 },
        ],
        90,
      ),
    ).toEqual([
      { kind: "uptrend", minutes: 60, strength: 1 },
      { kind: "spike", minutes: 30, strength: 2 },
    ]);
    const plan = suggestedScenarios(3 * 1440 + 7);
    expect(plan.reduce((sum, scenario) => sum + scenario.minutes, 0)).toBe(3 * 1440 + 7);
  });

  it("builds the rules quiz from the competition's own rules", () => {
    const settings = competitionSettingsSchema.parse(
      settingsFromTemplate("prop_firm", { title: "T", startsAt }),
    );
    const quiz = buildRulesQuiz(settings);
    expect(quiz).toHaveLength(3);
    expect(quiz[0]?.options[quiz[0].answer]).toBe("3 lots");
    expect(quiz[1]?.options[quiz[1].answer]).toBe("No");
    expect(quiz[2]?.options[quiz[2].answer]).toBe("I am disqualified");
    for (const question of quiz)
      expect(new Set(question.options).size).toBe(question.options.length);
  });

  it("accepts sensible nicknames only", () => {
    const ok = (nickname: string) =>
      joinCompetitionBodySchema.safeParse({ nickname, acceptRules: true }).success;
    expect(ok("Gold Bug_7")).toBe(true);
    expect(ok("Трейдер")).toBe(true);
    expect(ok("x")).toBe(false);
    expect(ok("<script>")).toBe(false);
    expect(
      joinCompetitionBodySchema.safeParse({ nickname: "Gold", acceptRules: false }).success,
    ).toBe(false);
  });
});
