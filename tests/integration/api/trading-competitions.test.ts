import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import {
  changeCompetitionStatus,
  createCompetition,
  getCompetitionForAdmin,
  listParticipantsForAdmin,
  previewMarket,
  reviewParticipant,
  updateCompetition,
} from "../../../backend/apps/api/src/server/trading-competitions/trading-competitions.admin.service";
import {
  closeMyPosition,
  getLeaderboard,
  getMyAccount,
  getMyCompetition,
  getMyReport,
  getRecords,
  getTraderStats,
  joinCompetition,
  listMyCompetitions,
  modifyMyPosition,
  placeMyOrder,
  saveMyReflection,
} from "../../../backend/apps/api/src/server/trading-competitions/trading-competitions.learner.service";
import {
  competitionSettingsSchema,
  placeOrderBodySchema,
  settingsFromTemplate,
  type CompetitionSettings,
} from "../../../backend/apps/api/src/server/trading-competitions/trading-competitions.schemas";
import {
  createLessonEngineFixture,
  lessonTenantTx,
  type LessonEngineFixture,
} from "../../fixtures/lesson-engine-fixture";

/**
 * Trading competitions (client request, 1 Jan 2027): an admin sets one up, learners
 * join and trade on the simulated gold market, and the admin confirms the
 * results. Runs against the real database with a competition a few seconds long.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

function asMember(fixture: LessonEngineFixture, membershipId: string) {
  const ctx = lessonTenantTx(fixture, membershipId);
  return { ctx, run: <T>(fn: (tx: TenantTx) => Promise<T>) => withTenantTx(ctx, fn) };
}

function settingsFor(
  startsAt: Date,
  endsAt: Date,
  change: Partial<CompetitionSettings> = {},
): CompetitionSettings {
  const base = settingsFromTemplate("beginner", {
    title: "Gold sprint",
    startsAt: startsAt.toISOString(),
  });
  return competitionSettingsSchema.parse({
    ...base,
    endsAt: endsAt.toISOString(),
    qualification: {
      minTradingDays: null,
      minClosedTrades: null,
      finishAboveStart: false,
      consistencyCapPercent: null,
      countedTradesLimit: null,
    },
    ...change,
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describeWithDb("trading competitions", () => {
  it("runs a competition from draft to confirmed results", async () => {
    const academy = await createLessonEngineFixture();
    const admin = asMember(academy, academy.instructorMembershipId);
    const learner = asMember(academy, academy.learnerMembershipId);
    const other = asMember(academy, academy.otherInstructorMembershipId);
    const endsAt = new Date(Date.now() + 8_000);
    const settings = settingsFor(new Date(Date.now() - 60_000), endsAt);

    const created = await admin.run((tx) => createCompetition(tx, admin.ctx, settings));
    const id = created.data.id;
    expect(created.data.status).toBe("draft");
    expect(JSON.stringify(created)).not.toContain("seed");

    // Drafts are invisible to learners.
    const before = await learner.run((tx) => listMyCompetitions(tx, learner.ctx));
    expect(before.data.items.map((item) => item.id)).not.toContain(id);
    await expect(learner.run((tx) => getMyCompetition(tx, learner.ctx, id))).rejects.toThrow(
      /Competition not found/,
    );

    const published = await admin.run((tx) =>
      changeCompetitionStatus(tx, admin.ctx, id, { action: "publish" }),
    );
    expect(published.data.status).toBe("live");

    const preview = await admin.run((tx) => previewMarket(tx, id));
    expect(preview.data.candles.length).toBeGreaterThan(0);

    const detail = await learner.run((tx) => getMyCompetition(tx, learner.ctx, id));
    expect(detail.data).toMatchObject({ eligibility: "can_join", status: "live" });
    expect(detail.data.rulesQuiz).toHaveLength(3);

    // The rules quiz is checked on the server.
    await expect(
      learner.run((tx) =>
        joinCompetition(tx, learner.ctx, id, {
          nickname: "Aurum",
          acceptRules: true,
          quizAnswers: [1, 1, 1],
        }),
      ),
    ).rejects.toThrow(/quiz answers/);
    const joined = await learner.run((tx) =>
      joinCompetition(tx, learner.ctx, id, {
        nickname: "Aurum",
        acceptRules: true,
        quizAnswers: [0, 0, 0],
      }),
    );
    expect(joined.data).toMatchObject({ status: "active", balance: 10_000, equity: 10_000 });
    expect(joined.data.market.quote).not.toBeNull();
    expect(joined.data.market.candles.length).toBeGreaterThan(0);

    // Nicknames are unique per competition, ignoring case.
    await expect(
      other.run((tx) =>
        joinCompetition(tx, other.ctx, id, {
          nickname: "aurum",
          acceptRules: true,
          quizAnswers: [0, 0, 0],
        }),
      ),
    ).rejects.toThrow(/already uses that nickname/);
    await other.run((tx) =>
      joinCompetition(tx, other.ctx, id, {
        nickname: "Bullion",
        acceptRules: true,
        quizAnswers: [0, 0, 0],
      }),
    );
    await expect(
      learner.run((tx) =>
        joinCompetition(tx, learner.ctx, id, {
          nickname: "Again",
          acceptRules: true,
          quizAnswers: [0, 0, 0],
        }),
      ),
    ).rejects.toThrow(/already joined/);

    // A refused order comes back with the account instead of failing.
    const noStop = await learner.run((tx) =>
      placeMyOrder(tx, learner.ctx, id, placeOrderBodySchema.parse({ side: "buy", lots: 0.05 })),
    );
    expect(noStop.data.rejection?.code).toBe("stop_loss_required");
    expect(noStop.data.account.positions).toHaveLength(0);

    const bid = joined.data.market.quote?.bid ?? 4000;
    const opened = await learner.run((tx) =>
      placeMyOrder(
        tx,
        learner.ctx,
        id,
        placeOrderBodySchema.parse({
          side: "buy",
          lots: 0.05,
          stopLoss: bid - 20,
          note: "Range low",
        }),
      ),
    );
    expect(opened.data.rejection).toBeNull();
    const position = opened.data.account.positions[0];
    expect(position).toMatchObject({ side: "buy", lots: 0.05, note: "Range low" });
    const positionId = position?.id ?? "p1";

    const moved = await learner.run((tx) =>
      modifyMyPosition(tx, learner.ctx, id, positionId, { stopLoss: bid - 10, takeProfit: null }),
    );
    expect(moved.data.account.positions[0]?.stopLoss).toBe(bid - 10);

    const closed = await learner.run((tx) => closeMyPosition(tx, learner.ctx, id, positionId));
    expect(closed.data.account.positions).toHaveLength(0);
    expect(closed.data.account.recentTrades[0]).toMatchObject({ id: positionId, reason: "manual" });

    // One trade stays open until the end.
    await learner.run((tx) =>
      placeMyOrder(
        tx,
        learner.ctx,
        id,
        placeOrderBodySchema.parse({ side: "sell", lots: 0.02, stopLoss: bid + 40 }),
      ),
    );

    // Once running, only wording, picture and awards can change.
    const edited = await admin.run((tx) =>
      updateCompetition(tx, admin.ctx, id, {
        ...settings,
        title: "Gold sprint (week 1)",
        rules: { ...settings.rules, leverage: 500 },
      }),
    );
    expect(edited.data.settings.title).toBe("Gold sprint (week 1)");
    expect(edited.data.settings.rules.leverage).toBe(settings.rules.leverage);

    const live = await learner.run((tx) => getLeaderboard(tx, learner.ctx, id));
    expect(live.data.results).toBe("live");
    expect(live.data.me?.name).toBe("Aurum");

    const flagged = await admin.run((tx) => {
      const participant = live.data.rows.find((row) => row.name === "Bullion");
      return reviewParticipant(tx, admin.ctx, id, participant?.participantId ?? randomUUID(), {
        flaggedForReview: true,
        reviewNote: "Check the trading pattern.",
      });
    });
    expect(flagged.data).toMatchObject({ flaggedForReview: true, status: "active" });

    // Wait for the competition to end.
    await sleep(Math.max(0, endsAt.getTime() - Date.now() + 1_500));

    await expect(
      learner.run((tx) =>
        placeMyOrder(
          tx,
          learner.ctx,
          id,
          placeOrderBodySchema.parse({ side: "buy", lots: 0.01, stopLoss: 1 }),
        ),
      ),
    ).rejects.toThrow(/only while the competition is running/);
    await learner.run((tx) =>
      saveMyReflection(tx, learner.ctx, id, {
        reflection:
          "I kept my stops tight and closed the first trade by hand when the range broke.",
      }),
    );

    const provisional = await learner.run((tx) => getLeaderboard(tx, learner.ctx, id));
    expect(provisional.data.results).toBe("provisional");

    const finalised = await admin.run((tx) =>
      changeCompetitionStatus(tx, admin.ctx, id, { action: "finalise" }),
    );
    expect(finalised.data.status).toBe("final");
    expect(finalised.data.resultsFinalisedAt).not.toBeNull();

    const participants = await admin.run((tx) => listParticipantsForAdmin(tx, id));
    expect(participants.data.items.map((item) => item.rank).sort()).toEqual([1, 2]);
    for (const item of participants.data.items) {
      expect(item.metrics).not.toBeNull();
      expect(item.behaviour?.findings).toHaveLength(7);
    }

    const account = await learner.run((tx) => getMyAccount(tx, learner.ctx, id));
    expect(account.data.positions).toHaveLength(0);
    expect(account.data.recentTrades.map((trade) => trade.reason)).toEqual([
      "competition_end",
      "manual",
    ]);
    const trades = await admin.run(
      (tx) =>
        tx.$queryRaw<Array<{ close_reason: string }>>`
        SELECT close_reason FROM trading_competition_trades WHERE competition_id = ${id}::uuid
        ORDER BY closed_second, position_ref`,
    );
    expect(trades.map((trade) => trade.close_reason).sort()).toEqual(["competition_end", "manual"]);

    const board = await learner.run((tx) => getLeaderboard(tx, learner.ctx, id));
    expect(board.data.results).toBe("final");
    expect(board.data.podium.map((place) => place.place)).toEqual([1, 2]);
    const mine = board.data.rows.find((row) => row.isMe);
    expect(mine?.trades).toBe(2);
    expect(mine?.averageHoldMinutes).not.toBeNull();

    // Any listed trader's stats open from the leaderboard, with the leaderboard name only.
    const rival = board.data.rows.find((row) => row.name === "Bullion");
    const stats = await learner.run((tx) =>
      getTraderStats(tx, learner.ctx, id, rival?.participantId ?? randomUUID()),
    );
    expect(stats.data).toMatchObject({
      name: "Bullion",
      isMe: false,
      startingBalance: settings.rules.startingBalance,
    });
    // The score is shared once the competition ends; this entry may be too small to score.
    expect(stats.data).toHaveProperty("disciplineScore");
    expect(stats.data.trades).toBe(rival?.trades);
    expect(JSON.stringify(stats)).not.toMatch(/note|reflection|membership/i);
    await expect(
      learner.run((tx) => getTraderStats(tx, learner.ctx, id, randomUUID())),
    ).rejects.toThrow(/not available/);

    // The list shows the podium for confirmed competitions.
    const finished = await learner.run((tx) => listMyCompetitions(tx, learner.ctx));
    expect(finished.data.items.find((item) => item.id === id)?.podium).toHaveLength(2);
    const finishedDetail = await learner.run((tx) => getMyCompetition(tx, learner.ctx, id));
    expect(finishedDetail.data.podium.map((place) => place.place)).toEqual([1, 2]);

    // Records come from confirmed competitions; both traders finished one.
    const records = await learner.run((tx) => getRecords(tx, learner.ctx));
    expect(records.data.competitionsCounted).toBe(1);
    const finishedRecord = records.data.records.find(
      (record) => record.key === "competitions_finished",
    );
    expect(finishedRecord).toMatchObject({ value: 1, competitionId: null });
    expect(finishedRecord?.myBest).toBe(1);
    expect(records.data.records.find((record) => record.key === "podium_finishes")?.value).toBe(1);

    const report = await learner.run((tx) => getMyReport(tx, learner.ctx, id));
    expect(report.data.metrics.closedTrades).toBe(2);
    expect(report.data.awards.map((award) => award.key)).toEqual(
      expect.arrayContaining(["podium", "participation"]),
    );
    expect(report.data.reflection).toContain("kept my stops");
    // No certificate designs were picked, so nothing waits; no mentor reviews in this set-up.
    expect(report.data.awards.some((award) => award.certificatePending)).toBe(false);
    expect(report.data.mentorReview).toBeNull();
    // Everything happened on one day, so nobody is "most consistent".
    expect(report.data.awards.map((award) => award.key)).not.toContain("most_consistent");

    await expect(admin.run((tx) => updateCompetition(tx, admin.ctx, id, settings))).rejects.toThrow(
      /closed/,
    );
    const still = await admin.run((tx) => getCompetitionForAdmin(tx, id));
    expect(still.data.status).toBe("final");
  }, 60_000);

  it("checks included and paid entry before joining", async () => {
    const academy = await createLessonEngineFixture();
    const admin = asMember(academy, academy.instructorMembershipId);
    const learner = asMember(academy, academy.learnerMembershipId);
    const startsAt = new Date(Date.now() + 86_400_000);
    const endsAt = new Date(startsAt.getTime() + 7 * 86_400_000);

    const included = await admin.run((tx) =>
      createCompetition(
        tx,
        admin.ctx,
        settingsFor(startsAt, endsAt, { entryType: "included", includedCourseIds: [randomUUID()] }),
      ),
    );
    const paid = await admin.run((tx) =>
      createCompetition(
        tx,
        admin.ctx,
        settingsFor(startsAt, endsAt, { entryType: "paid", priceCents: 49_900, currency: "INR" }),
      ),
    );
    for (const id of [included.data.id, paid.data.id]) {
      const published = await admin.run((tx) =>
        changeCompetitionStatus(tx, admin.ctx, id, { action: "publish" }),
      );
      expect(published.data.status).toBe("scheduled");
    }

    const listed = await learner.run((tx) => listMyCompetitions(tx, learner.ctx));
    const byId = new Map(listed.data.items.map((item) => [item.id, item.eligibility]));
    expect(byId.get(included.data.id)).toBe("needs_course_or_plan");
    expect(byId.get(paid.data.id)).toBe("needs_purchase");
    await expect(
      learner.run((tx) =>
        joinCompetition(tx, learner.ctx, included.data.id, {
          nickname: "Aurum",
          acceptRules: true,
          quizAnswers: [0, 0, 0],
        }),
      ),
    ).rejects.toThrow(/included with a course or plan/);

    // Before the start the market is hidden and the entry waits.
    const freeSettings = settingsFor(startsAt, endsAt);
    const free = await admin.run((tx) => createCompetition(tx, admin.ctx, freeSettings));
    await admin.run((tx) =>
      changeCompetitionStatus(tx, admin.ctx, free.data.id, { action: "publish" }),
    );
    const waiting = await learner.run((tx) =>
      joinCompetition(tx, learner.ctx, free.data.id, {
        nickname: "Early",
        acceptRules: true,
        quizAnswers: [0, 0, 0],
      }),
    );
    expect(waiting.data).toMatchObject({ status: "registered" });
    expect(waiting.data.market).toMatchObject({ phase: "before_start", quote: null, candles: [] });
    await expect(
      learner.run((tx) =>
        placeMyOrder(
          tx,
          learner.ctx,
          free.data.id,
          placeOrderBodySchema.parse({ side: "buy", lots: 0.01, stopLoss: 1 }),
        ),
      ),
    ).rejects.toThrow(/only while the competition is running/);

    // A waiting entry follows the admin's changes to the balance and rules.
    await admin.run((tx) =>
      updateCompetition(tx, admin.ctx, free.data.id, {
        ...freeSettings,
        rules: { ...freeSettings.rules, startingBalance: 25_000 },
      }),
    );
    const reset = await learner.run((tx) => getMyAccount(tx, learner.ctx, free.data.id));
    expect(reset.data).toMatchObject({
      balance: 25_000,
      startingBalance: 25_000,
      status: "registered",
    });

    // Once someone has joined, the competition can't go back to draft.
    await expect(
      admin.run((tx) =>
        changeCompetitionStatus(tx, admin.ctx, free.data.id, { action: "unpublish" }),
      ),
    ).rejects.toThrow(/Learners have joined/);
  }, 60_000);

  it("runs a team competition ranked on the team's average", async () => {
    const academy = await createLessonEngineFixture();
    const admin = asMember(academy, academy.instructorMembershipId);
    const learner = asMember(academy, academy.learnerMembershipId);
    const other = asMember(academy, academy.otherInstructorMembershipId);
    const endsAt = new Date(Date.now() + 8_000);
    const teams = {
      enabled: true,
      list: [
        { key: "batch_a", name: "Batch A" },
        { key: "batch_b", name: "Batch B" },
      ],
      learnersChoose: true,
      minMembers: 1,
      ranking: "average_score" as const,
      podiumPlaces: 1,
    };
    const settings = settingsFor(new Date(Date.now() - 60_000), endsAt, { teams });
    const id = (await admin.run((tx) => createCompetition(tx, admin.ctx, settings))).data.id;
    await admin.run((tx) => changeCompetitionStatus(tx, admin.ctx, id, { action: "publish" }));

    const detail = await learner.run((tx) => getMyCompetition(tx, learner.ctx, id));
    expect(detail.data.teams).toMatchObject({
      learnersChoose: true,
      list: [
        { key: "batch_a", members: 0 },
        { key: "batch_b", members: 0 },
      ],
    });

    const entry = { acceptRules: true as const, quizAnswers: [0, 0, 0] };
    await expect(
      learner.run((tx) => joinCompetition(tx, learner.ctx, id, { ...entry, nickname: "Aurum" })),
    ).rejects.toThrow(/Choose your team/);
    await expect(
      learner.run((tx) =>
        joinCompetition(tx, learner.ctx, id, { ...entry, nickname: "Aurum", teamKey: "batch_z" }),
      ),
    ).rejects.toThrow(/Choose your team/);
    await learner.run((tx) =>
      joinCompetition(tx, learner.ctx, id, { ...entry, nickname: "Aurum", teamKey: "batch_a" }),
    );
    await other.run((tx) =>
      joinCompetition(tx, other.ctx, id, { ...entry, nickname: "Bullion", teamKey: "batch_b" }),
    );
    const mine = await learner.run((tx) => getMyCompetition(tx, learner.ctx, id));
    expect(mine.data.myEntry?.teamKey).toBe("batch_a");

    // The academy can move a trader, but only into one of the competition's teams.
    const participants = await admin.run((tx) => listParticipantsForAdmin(tx, id));
    const bullion = participants.data.items.find((item) => item.nickname === "Bullion");
    expect(bullion?.teamKey).toBe("batch_b");
    await expect(
      admin.run((tx) =>
        reviewParticipant(tx, admin.ctx, id, bullion?.id ?? randomUUID(), { teamKey: "batch_z" }),
      ),
    ).rejects.toThrow(/one of this competition's teams/);
    const moved = await admin.run((tx) =>
      reviewParticipant(tx, admin.ctx, id, bullion?.id ?? randomUUID(), { teamKey: "batch_a" }),
    );
    expect(moved.data.teamKey).toBe("batch_a");

    // While it runs, teams can be renamed and added, but a saved team is never dropped.
    const edited = await admin.run((tx) =>
      updateCompetition(tx, admin.ctx, id, {
        ...settings,
        teams: {
          ...teams,
          ranking: "average_discipline",
          list: [
            { key: "batch_b", name: "Batch B (evening)" },
            { key: "batch_c", name: "Batch C" },
          ],
        },
      }),
    );
    expect(edited.data.settings.teams.list.map((team) => team.name)).toEqual([
      "Batch A",
      "Batch B (evening)",
      "Batch C",
    ]);
    expect(edited.data.settings.teams.ranking).toBe("average_score");
    await admin.run((tx) =>
      reviewParticipant(tx, admin.ctx, id, bullion?.id ?? randomUUID(), { teamKey: "batch_b" }),
    );

    const live = await learner.run((tx) => getLeaderboard(tx, learner.ctx, id));
    expect(live.data.rows.find((row) => row.isMe)?.team).toBe("Batch A");
    expect(live.data.teams?.rows.map((team) => team.key).sort()).toEqual([
      "batch_a",
      "batch_b",
      "batch_c",
    ]);
    expect(live.data.teams?.rows.find((team) => team.key === "batch_a")?.isMine).toBe(true);
    // Discipline scores stay private until the end.
    expect(live.data.teams?.rows.every((team) => team.averageDiscipline === null)).toBe(true);

    await sleep(Math.max(0, endsAt.getTime() - Date.now() + 1_500));
    await admin.run((tx) => changeCompetitionStatus(tx, admin.ctx, id, { action: "finalise" }));

    const board = await learner.run((tx) => getLeaderboard(tx, learner.ctx, id));
    const standings = board.data.teams?.rows ?? [];
    // Batch C has no members, so it is listed without a place.
    expect(standings.find((team) => team.key === "batch_c")).toMatchObject({
      place: null,
      members: 0,
    });
    const placed = standings.filter((team) => team.place !== null);
    expect(placed.map((team) => team.key).sort()).toEqual(["batch_a", "batch_b"]);
    const winners = new Set(placed.filter((team) => team.place === 1).map((team) => team.key));
    expect(winners.size).toBeGreaterThan(0);

    const after = await admin.run((tx) => listParticipantsForAdmin(tx, id));
    for (const item of after.data.items) {
      const teamAward = item.awards.find((award) => award.key === "team_podium");
      if (item.teamKey && winners.has(item.teamKey)) {
        expect(teamAward?.place).toBe(1);
      } else {
        expect(teamAward).toBeUndefined();
      }
    }

    const report = await learner.run((tx) => getMyReport(tx, learner.ctx, id));
    expect(report.data.team).toMatchObject({ key: "batch_a", isMine: true, counted: 1 });
  }, 60_000);
});
