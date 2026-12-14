import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import {
  getAttempt,
  saveAttemptAnswer,
  startAttempt,
  submitAttempt,
} from "../../../backend/apps/api/src/server/attempts/attempts.service";
import {
  getGradingTaskDetail,
  gradeGradingTask,
} from "../../../backend/apps/api/src/server/grading/grading.service";
import {
  getScoreAttemptReview,
  saveAttemptGrading,
} from "../../../backend/apps/api/src/server/reports/progress-score-attempt-review.service";
import { regradeScoreAttempts } from "../../../backend/apps/api/src/server/reports/progress-score-regrade.service";
import {
  publishScoringConfig,
  replaceProfileBands,
} from "../../../backend/apps/api/src/server/competency/scoring-config.service";
import {
  createAnalyticsOutboxConsumers,
  createCompetencyOutboxConsumers,
} from "../../../backend/apps/api/src/events/outbox-consumers";
import { analyticsRepository } from "@atlas/domain/analytics/analytics.repository";
import { progressScoreQuizDetailRepository } from "@atlas/domain/reports/progress-score-quiz-detail.repository";
import {
  adminCtx,
  authoringTenantTx,
  createAssessmentFixture,
  instructorCtx,
  learnerCtx,
  publishAssessmentFixture,
} from "../../fixtures/assessment-fixture";
import {
  seedDimension,
  seedScoringProfile,
  type CompetencyConfigFixture,
} from "../../fixtures/competency-config-fixture";

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

type Fixture = Awaited<ReturnType<typeof createAssessmentFixture>>;

/** One choice question (1 mark), one short answer and one long answer (2 marks), all answered. */
async function submittedAttempt() {
  const fixture = await createAssessmentFixture();
  const longItemId = randomUUID();
  await withTenantTx(authoringTenantTx(fixture), async (tx) => {
    await tx.$executeRaw`
      insert into items (
        id, tenant_id, item_type_key, stem_json, explanation_json, status, tags,
        created_by_membership_id, created_at, updated_at
      )
      values (
        ${longItemId}::uuid, ${fixture.tenantId}::uuid, 'long_answer',
        ${JSON.stringify({ stem: "Describe your plan." })}::jsonb,
        ${JSON.stringify({ answerKey: { rubric: "manual" } })}::jsonb,
        'PUBLISHED', ${["manual"]}::text[], ${fixture.instructorMembershipId}::uuid, now(), now()
      )
    `;
    await tx.$executeRaw`
      insert into assessment_items (
        id, tenant_id, assessment_id, item_id, position, points, config_json, created_at
      )
      select gen_random_uuid(), ${fixture.tenantId}::uuid, ${fixture.assessmentId}::uuid,
        ${longItemId}::uuid, max(position) + 1, 2, '{}'::jsonb, now()
      from assessment_items where assessment_id = ${fixture.assessmentId}::uuid
    `;
  });
  await publishAssessmentFixture(fixture);

  const learner = learnerCtx(fixture, "req_review_submit");
  const asLearner = authoringTenantTx(fixture, fixture.learnerMembershipId);
  const started = await withTenantTx(asLearner, (tx) =>
    startAttempt(tx, learner, fixture.assessmentId, `idem-${randomUUID()}`),
  );
  const { rows, correct } = await withTenantTx(authoringTenantTx(fixture), async (tx) => ({
    rows: await tx.$queryRaw<Array<{ id: string; item_id: string; points: number }>>`
      select id::text, item_id::text, points::float as points from assessment_items
      where assessment_id = ${fixture.assessmentId}::uuid
    `,
    correct: await tx.$queryRaw<Array<{ id: string }>>`
      select id::text from item_options
      where item_id = ${fixture.mcqItemId}::uuid and is_correct
    `,
  }));
  await withTenantTx(asLearner, async (tx) => {
    for (const [itemId, answerJson] of [
      [fixture.mcqItemId, { selectedOptionId: correct[0]?.id }],
      [fixture.shortAnswerItemId, { value: "Keep risk small" }],
      [longItemId, { value: "One setup, one market" }],
    ] as const) {
      await saveAttemptAnswer(
        tx,
        learner,
        started.data.id,
        { itemId, answerJson },
        `idem-${itemId}`,
      );
    }
    await submitAttempt(tx, learner, started.data.id, `idem-submit-${started.data.id}`);
  });

  const row = (itemId: string) => {
    const found = rows.find((entry) => entry.item_id === itemId);
    if (!found) throw new Error("missing assessment item");
    return found;
  };
  return {
    fixture,
    attemptId: started.data.id,
    choice: row(fixture.mcqItemId),
    short: row(fixture.shortAnswerItemId),
    long: row(longItemId),
  };
}

const review = (fixture: Fixture, attemptId: string) =>
  withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
    const { data } = await getScoreAttemptReview(
      tx,
      adminCtx(fixture, "req_review_read"),
      fixture.assessmentId,
      attemptId,
    );
    return {
      ...data,
      question: (id: string) => data.questions.find((entry) => entry.assessmentItemId === id),
    };
  });

const mark = (
  fixture: Fixture,
  attemptId: string,
  items: Array<{ assessmentItemId: string; pointsAwarded: number; feedback?: string }>,
) =>
  withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), (tx) =>
    saveAttemptGrading(
      tx,
      adminCtx(fixture, `req_review_save_${randomUUID()}`),
      fixture.assessmentId,
      attemptId,
      { items, notifyLearner: false },
    ),
  );

const regrade = (fixture: Fixture, attemptId: string) =>
  withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), (tx) =>
    regradeScoreAttempts(tx, adminCtx(fixture, "req_regrade"), fixture.assessmentId, {
      scope: "selected",
      attemptIds: [attemptId],
      notifyLearners: false,
    }),
  );

const learnerResult = (fixture: Fixture, attemptId: string) =>
  withTenantTx(authoringTenantTx(fixture, fixture.learnerMembershipId), (tx) =>
    getAttempt(tx, learnerCtx(fixture, "req_result"), attemptId),
  );

const taskOf = (fixture: Fixture, attemptId: string) =>
  withTenantTx(authoringTenantTx(fixture), async (tx) => {
    const tasks = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      select id::text, status from grading_tasks where attempt_id = ${attemptId}::uuid
    `;
    expect(tasks).toHaveLength(1);
    return tasks[0] ?? { id: "", status: "" };
  });

const gradedEvents = (fixture: Fixture, attemptId: string) =>
  withTenantTx(authoringTenantTx(fixture), async (tx) => {
    const rows = await tx.$queryRaw<Array<{ count: number }>>`
      select count(*)::int as count from outbox_events
      where aggregate_id = ${attemptId} and event_type = 'assessment.graded'
    `;
    return rows[0]?.count ?? 0;
  });

/** The author swaps the correct option of the choice question. */
const swapCorrectOption = async (fixture: Fixture) => {
  await withTenantTx(authoringTenantTx(fixture), async (tx) => {
    await tx.$executeRaw`
      update item_options set is_correct = not is_correct
      where item_id = ${fixture.mcqItemId}::uuid
    `;
    await tx.$executeRaw`
      update items set explanation_json = jsonb_build_object('answerKey', jsonb_build_object(
        'correctOptionId',
        (select id::text from item_options where item_id = items.id and is_correct)
      ))
      where id = ${fixture.mcqItemId}::uuid
    `;
  });
};

describeWithDb("score review marking", () => {
  it("marks one question, leaves the others waiting, then finishes the attempt", async () => {
    const { fixture, attemptId, short, long } = await submittedAttempt();

    const before = await review(fixture, attemptId);
    expect(before.summary).toMatchObject({ correctCount: 1, needsGradingCount: 2 });
    // Blank, so a real 0 can be told from "not marked yet".
    expect(before.question(short.id)).toMatchObject({
      pointsAwarded: null,
      outcome: "needs_grading",
    });

    const first = await mark(fixture, attemptId, [
      { assessmentItemId: short.id, pointsAwarded: short.points, feedback: "Clear." },
    ]);
    expect(first.data).toMatchObject({ scorePct: null, resultStatus: "pending" });
    const half = await review(fixture, attemptId);
    expect(half.attempt.status).toBe("SUBMITTED");
    expect(half.summary).toMatchObject({ correctCount: 2, needsGradingCount: 1 });
    expect(half.question(short.id)).toMatchObject({ outcome: "correct", feedback: "Clear." });
    expect(half.question(long.id)).toMatchObject({ pointsAwarded: null, outcome: "needs_grading" });
    expect((await taskOf(fixture, attemptId)).status).toBe("in_progress");
    expect(await gradedEvents(fixture, attemptId)).toBe(0);
    expect((await learnerResult(fixture, attemptId)).data).toMatchObject({ marking: null });

    const second = await mark(fixture, attemptId, [
      { assessmentItemId: long.id, pointsAwarded: 1, feedback: "Add your exit rule." },
    ]);
    const total = 1 + short.points + long.points;
    expect(second.data.scorePct).toBeCloseTo(((total - 1) / total) * 100, 0);
    const done = await review(fixture, attemptId);
    expect(done.attempt.status).toBe("GRADED");
    expect(done.summary).toMatchObject({ correctCount: 2, needsGradingCount: 0 });
    expect(done.question(long.id)).toMatchObject({ pointsAwarded: 1, outcome: "incorrect" });
    expect((await taskOf(fixture, attemptId)).status).toBe("graded");
    expect(await gradedEvents(fixture, attemptId)).toBe(1);

    const result = await learnerResult(fixture, attemptId);
    expect(result.data).toMatchObject({
      marking: { feedback: "Question 2: Clear.\n\nQuestion 3: Add your exit rule." },
    });
  });

  it("accepts a real 0 without feedback", async () => {
    const { fixture, attemptId, short } = await submittedAttempt();
    await mark(fixture, attemptId, [{ assessmentItemId: short.id, pointsAwarded: 0 }]);
    expect((await review(fixture, attemptId)).question(short.id)).toMatchObject({
      pointsAwarded: 0,
      outcome: "incorrect",
    });
  });

  it("changes a mark later, removes feedback, and announces a pass only once", async () => {
    const { fixture, attemptId, short, long } = await submittedAttempt();
    await mark(fixture, attemptId, [
      { assessmentItemId: short.id, pointsAwarded: 0, feedback: "Too short." },
      { assessmentItemId: long.id, pointsAwarded: 0 },
    ]);
    expect(await gradedEvents(fixture, attemptId)).toBe(1);

    const full = [
      { assessmentItemId: short.id, pointsAwarded: short.points, feedback: "" },
      { assessmentItemId: long.id, pointsAwarded: long.points },
    ];
    expect((await mark(fixture, attemptId, full)).data).toMatchObject({
      scorePct: 100,
      resultStatus: "pass",
    });
    expect((await review(fixture, attemptId)).question(short.id)?.feedback).toBeNull();
    expect(await gradedEvents(fixture, attemptId)).toBe(2);

    await mark(fixture, attemptId, [{ assessmentItemId: long.id, pointsAwarded: 0 }]);
    await mark(fixture, attemptId, full);
    expect(await gradedEvents(fixture, attemptId)).toBe(2);
  });

  it("shows questions marked in the grading queue as marked", async () => {
    const { fixture, attemptId, short, long } = await submittedAttempt();
    const { id } = await taskOf(fixture, attemptId);
    await withTenantTx(authoringTenantTx(fixture), (tx) =>
      gradeGradingTask(tx, instructorCtx(fixture, "req_queue"), id, {
        score: short.points + long.points,
        feedback: "Good work.",
      }),
    );
    const marked = await review(fixture, attemptId);
    expect(marked.summary).toMatchObject({ correctCount: 3, needsGradingCount: 0 });
    expect(marked.question(long.id)).toMatchObject({
      pointsAwarded: long.points,
      outcome: "correct",
    });
  });

  it("keeps marks from Score review when the grading queue finishes the rest", async () => {
    const { fixture, attemptId, short, long } = await submittedAttempt();
    await mark(fixture, attemptId, [
      { assessmentItemId: short.id, pointsAwarded: short.points, feedback: "Clear." },
    ]);
    const { id } = await taskOf(fixture, attemptId);
    const grader = instructorCtx(fixture, "req_queue_rest");
    const detail = await withTenantTx(authoringTenantTx(fixture), (tx) =>
      getGradingTaskDetail(tx, grader, id),
    );
    expect(detail.data).toMatchObject({ status: "IN_PROGRESS", existingGrade: null });
    await withTenantTx(authoringTenantTx(fixture), (tx) =>
      gradeGradingTask(tx, grader, id, { score: short.points, feedback: "Plan is missing." }),
    );
    const marked = await review(fixture, attemptId);
    expect(marked.question(short.id)).toMatchObject({
      pointsAwarded: short.points,
      feedback: "Clear.",
    });
    expect(marked.question(long.id)?.pointsAwarded).toBe(0);
  });

  it("leaves out questions a random draw didn't ask", async () => {
    const { fixture, attemptId, choice, short } = await submittedAttempt();
    await withTenantTx(authoringTenantTx(fixture), async (tx) => {
      const drawn = { itemOrder: [choice.id, short.id], optionOrder: {}, drawn: true };
      await tx.$executeRaw`
        update attempts
        set metadata_json = metadata_json || ${JSON.stringify({ presentation: drawn })}::jsonb
        where id = ${attemptId}::uuid
      `;
    });
    expect((await review(fixture, attemptId)).summary.questionCount).toBe(2);
    const marked = await mark(fixture, attemptId, [
      { assessmentItemId: short.id, pointsAwarded: short.points },
    ]);
    expect(marked.data).toMatchObject({ scorePct: 100, resultStatus: "pass" });
  });

  it("refuses marks above the maximum and marks on automatic questions", async () => {
    const { fixture, attemptId, choice, long } = await submittedAttempt();
    await expect(
      mark(fixture, attemptId, [{ assessmentItemId: long.id, pointsAwarded: 3 }]),
    ).rejects.toMatchObject({ status: 400, message: "Points for question 3 exceed max 2." });
    await expect(
      mark(fixture, attemptId, [{ assessmentItemId: choice.id, pointsAwarded: 0 }]),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describeWithDb("bulk regrade", () => {
  it("uses the corrected answer key and keeps marks given by hand", async () => {
    const { fixture, attemptId, choice, short, long } = await submittedAttempt();
    await mark(fixture, attemptId, [
      { assessmentItemId: short.id, pointsAwarded: short.points },
      { assessmentItemId: long.id, pointsAwarded: long.points },
    ]);

    await swapCorrectOption(fixture);
    expect((await regrade(fixture, attemptId)).data).toMatchObject({ regradedCount: 1 });

    const total = choice.points + short.points + long.points;
    const after = await review(fixture, attemptId);
    expect(after.attempt.status).toBe("GRADED");
    expect(after.attempt.scorePct).toBeCloseTo(((total - choice.points) / total) * 100, 0);
    expect(after.question(choice.id)).toMatchObject({ pointsAwarded: 0, outcome: "incorrect" });
    expect(after.question(long.id)).toMatchObject({ pointsAwarded: long.points });

    // The quiz's question statistics follow the regrade too.
    const stats = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) => progressScoreQuizDetailRepository.listItemAnalysis(tx, fixture.assessmentId),
    );
    expect(JSON.stringify(stats)).toContain(fixture.mcqItemId);
    expect(stats.find((entry) => entry.itemId === fixture.mcqItemId)).toMatchObject({
      correctRatePct: 0,
    });

    // A later mark builds on the regraded marks, not the submitted ones.
    const later = await mark(fixture, attemptId, [
      { assessmentItemId: short.id, pointsAwarded: short.points },
    ]);
    expect(later.data.scorePct).toBe(after.attempt.scorePct);
  });

  it("leaves an attempt waiting when its written answers aren't marked", async () => {
    const { fixture, attemptId } = await submittedAttempt();
    await regrade(fixture, attemptId);
    const after = await review(fixture, attemptId);
    expect(after.attempt).toMatchObject({ status: "SUBMITTED", scorePct: null });
    expect(after.summary.needsGradingCount).toBe(2);
  });
});

describeWithDb("marks in skill scores and question statistics", () => {
  type Submitted = Awaited<ReturnType<typeof submittedAttempt>>;

  /** One skill that the choice and the long question count towards equally. */
  async function withSkill(submitted: Submitted) {
    const fixture = submitted.fixture as CompetencyConfigFixture;
    const ctx = adminCtx(fixture, "req_skill_setup");
    const dimensionId = await seedDimension(fixture, { key: "planning", name: "Planning" });
    const profileId = await seedScoringProfile(fixture, { key: "default", name: "Default" });
    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
      for (const { item_id } of [submitted.choice, submitted.long]) {
        await tx.$executeRaw`
          insert into item_dimension_weights (id, tenant_id, item_id, dimension_id, weight, created_at)
          values (gen_random_uuid(), ${fixture.tenantId}::uuid, ${item_id}::uuid,
            ${dimensionId}::uuid, 1, now())
        `;
      }
      await replaceProfileBands(tx, ctx, profileId, {
        bands: [{ key: "all", label: "All", minScore: 0, maxScore: 100, sortOrder: 1 }],
      });
      await publishScoringConfig(tx, ctx, profileId, {});
    });
    return submitted;
  }

  /** Delivers the attempt's events that haven't been delivered yet, as the worker does. */
  function worker({ fixture, attemptId }: Submitted) {
    const delivered = new Set<string>();
    return async (order: "oldest" | "newest" = "oldest") => {
      const events = await withTenantTx(
        authoringTenantTx(fixture),
        (tx) => tx.$queryRaw<Array<{ id: string; event_type: string; payload_json: unknown }>>`
          select id::text, event_type, payload_json from outbox_events
          where aggregate_id = ${attemptId}
            and event_type like 'assessment.%' and event_type <> 'assessment.started'
          order by occurred_at asc
        `,
      );
      const waiting = events.filter((event) => !delivered.has(event.id));
      if (order === "newest") waiting.reverse();
      for (const event of waiting) {
        delivered.add(event.id);
        for (const consumers of [
          createCompetencyOutboxConsumers(),
          createAnalyticsOutboxConsumers(),
        ]) {
          for (const handler of consumers[event.event_type] ?? []) {
            await handler.handle({
              id: event.id,
              eventType: event.event_type,
              tenantId: fixture.tenantId,
              payload: event.payload_json,
              requestId: `req_worker_${event.id}`,
              idempotencyKey: event.id,
              attempt: 1,
            });
          }
        }
      }
      return waiting.map((event) => event.event_type);
    };
  }

  const skillScore = ({ fixture }: Submitted) =>
    withTenantTx(authoringTenantTx(fixture), async (tx) => {
      const rows = await tx.$queryRaw<Array<{ score: number }>>`
        select score::float as score from competency_scores
        where membership_id = ${fixture.learnerMembershipId}::uuid
      `;
      return rows[0]?.score ?? null;
    });

  /** Correct out of answered, from the stored totals and from the last 30 days. */
  const questionStats = ({ fixture }: Submitted, itemId: string) =>
    withTenantTx(authoringTenantTx(fixture), async (tx) => {
      const read = async (windowKey: string, rollingCutoff: Date | null) => {
        const rows = await analyticsRepository.listItemStatisticsForAssessment(tx, {
          itemIds: [itemId],
          windowKey,
          cursor: null,
          limit: 10,
          rollingCutoff,
        });
        return rows.map((row) => `${row.correct_count}/${row.attempts_count}`).join();
      };
      return {
        total: await read("all_time", null),
        recent: await read("rolling_30d", new Date(Date.now() - 86_400_000)),
      };
    });

  /** Passed out of submitted: the dashboard total, the funnel, and the members listed. */
  const passes = ({ fixture }: Submitted) =>
    withTenantTx(authoringTenantTx(fixture), async (tx) => {
      const today = new Date().toISOString().slice(0, 10);
      const from = new Date(`${today}T00:00:00.000Z`);
      const totals = await analyticsRepository.listRollups(tx, {
        rollupKeys: ["assessments_submitted", "assessments_passed"],
        subject: { subjectType: "tenant", subjectId: fixture.tenantId },
        from,
        to: from,
        cursor: null,
        limit: 10,
      });
      const total = (key: string) =>
        Number(totals.find((row) => row.rollup_key === key)?.metrics_json["count"] ?? 0);
      const funnel = await analyticsRepository.listFunnelRollups(tx, {
        funnelKey: "learning.engagement",
        stageKeys: ["assessment_passed"],
        from,
        to: from,
      });
      const { members } = await analyticsRepository.listDrillDownMembers(tx, {
        rollupKey: "assessments_passed",
        day: today,
        courseId: null,
        limit: 10,
      });
      return {
        total: `${total("assessments_passed")}/${total("assessments_submitted")}`,
        funnel: funnel[0]?.count ?? 0,
        members: members.length,
      };
    });

  it("counts a quiz as passed only when it reaches the quiz's own pass mark", async () => {
    const submitted = await submittedAttempt();
    const { fixture, attemptId } = submitted;
    const submission = async (scorePercent: number) => {
      await withTenantTx(
        authoringTenantTx(fixture),
        (tx) => tx.$executeRaw`
          update attempts set status = 'GRADED', score_pct = ${scorePercent}
          where id = ${attemptId}::uuid
        `,
      );
      for (const handler of createAnalyticsOutboxConsumers()["assessment.submitted"] ?? []) {
        await handler.handle({
          id: randomUUID(),
          eventType: "assessment.submitted",
          tenantId: fixture.tenantId,
          payload: {
            attemptId,
            assessmentId: fixture.assessmentId,
            membershipId: fixture.learnerMembershipId,
            status: "GRADED",
            scorePercent,
            requiresManualGrading: false,
          },
          requestId: "req_pass_mark",
          idempotencyKey: randomUUID(),
          attempt: 1,
        });
      }
    };

    // The pass mark is 70.
    await submission(65);
    expect(await passes(submitted)).toEqual({ total: "0/1", funnel: 0, members: 0 });
    await submission(70);
    expect(await passes(submitted)).toEqual({ total: "1/2", funnel: 1, members: 1 });

    await withTenantTx(
      authoringTenantTx(fixture),
      (tx) => tx.$executeRaw`
        update assessments set config_json = config_json || '{"passMarkPercent": 60}'::jsonb
        where id = ${fixture.assessmentId}::uuid
      `,
    );
    await submission(65);
    expect(await passes(submitted)).toEqual({ total: "2/3", funnel: 2, members: 1 });
  });

  it("counts a pass given by hand, and takes it back when the marks change", async () => {
    const submitted = await submittedAttempt();
    const { fixture, attemptId, short, long } = submitted;
    const deliver = worker(submitted);
    await deliver();
    expect(await passes(submitted)).toEqual({ total: "0/1", funnel: 0, members: 0 });

    const full = [
      { assessmentItemId: short.id, pointsAwarded: short.points },
      { assessmentItemId: long.id, pointsAwarded: long.points },
    ];
    const zero = full.map((item) => ({ ...item, pointsAwarded: 0 }));
    for (let round = 0; round < 2; round += 1) {
      await mark(fixture, attemptId, full);
      await deliver();
      expect(await passes(submitted)).toEqual({ total: "1/1", funnel: 1, members: 1 });
      await mark(fixture, attemptId, zero);
      await deliver();
      expect(await passes(submitted)).toEqual({ total: "0/1", funnel: 0, members: 0 });
    }

    // Delivered in the wrong order it still adds up.
    await mark(fixture, attemptId, full);
    await mark(fixture, attemptId, zero);
    await mark(fixture, attemptId, full);
    await deliver("newest");
    expect(await passes(submitted)).toEqual({ total: "1/1", funnel: 1, members: 1 });
  });

  it("leaves written answers out until they are marked, then counts their marks", async () => {
    const submitted = await withSkill(await submittedAttempt());
    const { fixture, attemptId, short, long } = submitted;
    const deliver = worker(submitted);

    await deliver();
    // The choice question alone; the long answer isn't a 0.
    expect(await skillScore(submitted)).toBe(100);
    expect(await questionStats(submitted, long.item_id)).toEqual({ total: "0/1", recent: "0/1" });

    // Half marked: the learner doesn't have the marks yet.
    await mark(fixture, attemptId, [{ assessmentItemId: long.id, pointsAwarded: 1 }]);
    expect(await deliver()).toEqual([]);
    expect(await skillScore(submitted)).toBe(100);

    await mark(fixture, attemptId, [{ assessmentItemId: short.id, pointsAwarded: short.points }]);
    expect((await deliver()).sort()).toEqual(["assessment.graded", "assessment.marks_changed"]);
    // 100 for the choice question and 50 for the long answer, each counted once.
    expect(await skillScore(submitted)).toBe(75);
    expect(await questionStats(submitted, long.item_id)).toEqual({ total: "0/1", recent: "0/1" });
    expect(await questionStats(submitted, short.item_id)).toEqual({ total: "1/1", recent: "1/1" });

    // A changed mark replaces the earlier one.
    await mark(fixture, attemptId, [{ assessmentItemId: long.id, pointsAwarded: long.points }]);
    expect(await deliver()).toEqual(["assessment.marks_changed"]);
    expect(await skillScore(submitted)).toBe(100);
    expect(await questionStats(submitted, long.item_id)).toEqual({ total: "1/1", recent: "1/1" });

    // Saving the same marks again changes nothing.
    await mark(fixture, attemptId, [{ assessmentItemId: long.id, pointsAwarded: long.points }]);
    expect(await deliver()).toEqual([]);
  });

  it("counts a submission on the day it was submitted, also when it is counted later", async () => {
    const submitted = await submittedAttempt();
    const { fixture, attemptId } = submitted;
    await withTenantTx(
      authoringTenantTx(fixture),
      (tx) => tx.$executeRaw`
        update attempts
        set started_at = '2026-11-03T09:00:00Z', submitted_at = '2026-11-03T10:00:00Z'
        where id = ${attemptId}::uuid
      `,
    );
    await worker(submitted)();
    const days = await withTenantTx(
      authoringTenantTx(fixture),
      (tx) => tx.$queryRaw<Array<{ day: string; count: number }>>`
        select (period_start at time zone 'UTC')::date::text as day,
          (metrics_json->>'count')::int as count
        from analytics_rollups
        where tenant_id = ${fixture.tenantId}::uuid
          and rollup_key = 'assessments_submitted' and subject_type = 'tenant'
      `,
    );
    expect(days).toEqual([{ day: "2026-11-03", count: 1 }]);
  });

  it("follows a regrade, and a regrade back", async () => {
    const submitted = await withSkill(await submittedAttempt());
    const { fixture, attemptId, choice, short, long } = submitted;
    const deliver = worker(submitted);
    await mark(fixture, attemptId, [
      { assessmentItemId: short.id, pointsAwarded: short.points },
      { assessmentItemId: long.id, pointsAwarded: long.points },
    ]);
    await deliver();
    expect(await skillScore(submitted)).toBe(100);
    expect(await questionStats(submitted, choice.item_id)).toEqual({ total: "1/1", recent: "1/1" });

    await swapCorrectOption(fixture);
    await regrade(fixture, attemptId);
    expect(await deliver()).toEqual(["assessment.marks_changed"]);
    expect(await skillScore(submitted)).toBe(50);
    expect(await questionStats(submitted, choice.item_id)).toEqual({ total: "0/1", recent: "0/1" });
    expect(await questionStats(submitted, long.item_id)).toEqual({ total: "1/1", recent: "1/1" });

    // The same answer key again: nothing to count.
    await regrade(fixture, attemptId);
    expect(await deliver()).toEqual([]);

    await swapCorrectOption(fixture);
    await regrade(fixture, attemptId);
    await deliver();
    expect(await skillScore(submitted)).toBe(100);
    expect(await questionStats(submitted, choice.item_id)).toEqual({ total: "1/1", recent: "1/1" });
  });

  it("gives the same numbers when the submission is counted last", async () => {
    const submitted = await withSkill(await submittedAttempt());
    const { fixture, attemptId, choice, short, long } = submitted;
    const deliver = worker(submitted);
    await mark(fixture, attemptId, [
      { assessmentItemId: short.id, pointsAwarded: short.points },
      { assessmentItemId: long.id, pointsAwarded: 1 },
    ]);
    await swapCorrectOption(fixture);
    await regrade(fixture, attemptId);

    expect((await deliver("newest")).at(-1)).toBe("assessment.submitted");
    expect(await skillScore(submitted)).toBe(25);
    expect(await questionStats(submitted, choice.item_id)).toEqual({ total: "0/1", recent: "0/1" });
    expect(await questionStats(submitted, short.item_id)).toEqual({ total: "1/1", recent: "1/1" });
    expect(await questionStats(submitted, long.item_id)).toEqual({ total: "0/1", recent: "0/1" });
  });
});
