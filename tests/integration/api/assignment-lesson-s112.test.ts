import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import {
  getAttempt,
  saveAttemptAnswer,
  startAttempt,
  submitAttempt,
} from "../../../backend/apps/api/src/server/attempts/attempts.service";
import {
  createCourseModule,
  submitCourseForReview,
} from "../../../backend/apps/api/src/server/courses/course-authoring.service";
import {
  getGradingTaskDetail,
  gradeGradingTask,
} from "../../../backend/apps/api/src/server/grading/grading.service";
import {
  getLessonAssignment,
  putLessonAssignment,
} from "../../../backend/apps/api/src/server/lessons/lesson-assignment.service";
import {
  lessonAssignmentResponseSchema,
  type PutLessonAssignmentBody,
} from "../../../backend/apps/api/src/server/lessons/lesson-assignment.schemas";
import {
  createLesson,
  getLessonForPlayer,
} from "../../../backend/apps/api/src/server/lessons/lessons.service";
import { createLessonBodySchema } from "../../../backend/apps/api/src/server/lessons/lesson-schemas";
import { recordLessonProgress } from "../../../backend/apps/api/src/server/lessons/lesson-progress.service";
import { actOnWorkflowTransition } from "../../../backend/apps/api/src/server/workflows/workflows.service";
import {
  adminCtx,
  authoringTenantTx,
  createCourseAuthoringFixture,
  instructorCtx,
  learnerCtx,
  type CourseAuthoringFixture,
} from "../../fixtures/course-authoring-fixture";

/**
 * QA remediation S1.12 (review 1 C25, review 2 H16; decision D10): an
 * assignment lesson. The instructor writes instructions, picks a written
 * answer or a file, the marks, a due date and a marking guide; the learner
 * hands in once; the work goes to the grading queue with the guide beside it;
 * marking it completes the lesson.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const SETUP: PutLessonAssignmentBody = {
  instructions: "Journal five trades with entry, exit, stop and the reason for each.",
  submissionType: "text",
  maxMarks: 20,
  dueAt: "2026-12-20T23:59:00+05:30",
  rubric: "10 marks: every trade complete\n10 marks: clear reasons",
  modelAnswer: "Trade 1: long EURUSD at 1.0850…",
};

function as<T>(
  fixture: CourseAuthoringFixture,
  membershipId: string,
  run: (tx: TenantTx) => Promise<T>,
) {
  return withTenantTx(authoringTenantTx(fixture, membershipId), run);
}

async function setUp() {
  const fixture = await createCourseAuthoringFixture();
  const instructor = instructorCtx(fixture);
  const lessonId = await as(fixture, fixture.instructorMembershipId, async (tx) => {
    const section = await createCourseModule(tx, instructor, fixture.draftCourseId, {
      title: "Journal",
    });
    const lesson = await createLesson(
      tx,
      instructor,
      section.data.id,
      createLessonBodySchema.parse({
        title: "Trade journal",
        slug: "trade-journal",
        lessonType: "assignment",
      }),
    );
    return lesson.data.id;
  });
  return { fixture, lessonId };
}

async function publishAndEnrol(fixture: CourseAuthoringFixture) {
  const submitted = await as(fixture, fixture.instructorMembershipId, (tx) =>
    submitCourseForReview(tx, instructorCtx(fixture), fixture.draftCourseId, {}),
  );
  await as(fixture, fixture.adminMembershipId, async (tx) => {
    await actOnWorkflowTransition(tx, adminCtx(fixture), submitted.data.workflowTransitionId, {
      action: "approve",
    });
    await tx.$executeRaw`
      insert into enrollments (id, tenant_id, course_id, membership_id, status, enrolled_at)
      values (${randomUUID()}::uuid, ${fixture.tenantId}::uuid, ${fixture.draftCourseId}::uuid,
              ${fixture.learnerMembershipId}::uuid, 'active', now())
    `;
  });
}

function playerAssignment(content: unknown) {
  const value = content as { kind?: string } | null;
  if (value?.kind !== "assignment") throw new Error("Expected assignment content");
  return value as {
    kind: "assignment";
    assessmentId: string | null;
    dueAt: string | null;
    maxMarks?: number | null;
    quiz?: { lastAttempt: { status: string; scorePercent: number | null } | null } | null;
  };
}

describeWithDb("assignment lessons (S1.12)", () => {
  it("is set up in the lesson, handed in once, marked with the guide beside it, and marking completes the lesson", async () => {
    const { fixture, lessonId } = await setUp();
    const instructor = instructorCtx(fixture);

    // Before setup: nothing to hand in.
    const empty = await as(fixture, fixture.instructorMembershipId, (tx) =>
      getLessonAssignment(tx, instructor, lessonId),
    );
    expect(empty.data).toMatchObject({ editable: true, setup: null, dueAt: null });

    const saved = await as(fixture, fixture.instructorMembershipId, (tx) =>
      putLessonAssignment(tx, instructor, lessonId, SETUP),
    );
    const assignment = lessonAssignmentResponseSchema.parse(saved).data;
    expect(assignment).toMatchObject({
      lessonTitle: "Trade journal",
      instructions: SETUP.instructions,
      dueAt: "2026-12-20T18:29:00.000Z",
      setup: {
        submissionType: "text",
        maxMarks: 20,
        rubric: SETUP.rubric,
        modelAnswer: SETUP.modelAnswer,
        submissionCount: 0,
      },
    });
    const assessmentId = assignment.setup?.assessmentId ?? "";

    // Saving again edits the same question rather than adding one.
    const resaved = await as(fixture, fixture.instructorMembershipId, (tx) =>
      putLessonAssignment(tx, instructor, lessonId, { ...SETUP, maxMarks: 25 }),
    );
    expect(resaved.data.setup).toMatchObject({ assessmentId, maxMarks: 25 });
    const items = await as(
      fixture,
      fixture.adminMembershipId,
      (tx) => tx.$queryRaw<Array<{ count: number; type: string; points: number }>>`
        select count(*) over ()::int as count, i.item_type_key as type, ai.points::float as points
        from assessment_items ai join items i on i.id = ai.item_id
        where ai.assessment_id = ${assessmentId}::uuid
      `,
    );
    expect(items).toEqual([{ count: 1, type: "long_answer", points: 25 }]);

    await publishAndEnrol(fixture);
    const learner = learnerCtx(fixture);

    // The learner sees the due date, the marks and that nothing is handed in.
    const before = await as(fixture, fixture.learnerMembershipId, (tx) =>
      getLessonForPlayer(tx, learner, lessonId),
    );
    const card = playerAssignment(before.data.content);
    expect(card).toMatchObject({
      assessmentId,
      dueAt: "2026-12-20T18:29:00.000Z",
      maxMarks: 25,
      quiz: { lastAttempt: null },
    });
    // The marking guide never reaches the learner.
    expect(JSON.stringify(before)).not.toContain("clear reasons");

    // No "mark complete" before the work is marked.
    await expect(
      as(fixture, fixture.learnerMembershipId, (tx) =>
        recordLessonProgress(tx, learner, lessonId, { completed: true }),
      ),
    ).rejects.toThrow(/submitted and marked/);

    // The learner hands in a written answer.
    const attemptId = await as(fixture, fixture.learnerMembershipId, async (tx) => {
      const attempt = await startAttempt(tx, learner, assessmentId, randomUUID());
      const itemId = await itemIdOf(tx, assessmentId);
      await saveAttemptAnswer(
        tx,
        learner,
        attempt.data.id,
        { itemId, answerJson: { value: "Trade 1: long gold at 2010, stop 2002…" } },
        randomUUID(),
      );
      const submitted = await submitAttempt(tx, learner, attempt.data.id, randomUUID());
      expect(submitted.data.status).toBe("SUBMITTED");
      return attempt.data.id;
    });

    // Now the hand-in type is fixed.
    await expect(
      as(fixture, fixture.instructorMembershipId, (tx) =>
        putLessonAssignment(tx, instructor, lessonId, { ...SETUP, submissionType: "file" }),
      ),
    ).rejects.toThrow(/already handed in work/);

    // The grader sees the rubric and model answer beside the work.
    const taskId = await as(fixture, fixture.adminMembershipId, async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        select id::text from grading_tasks where attempt_id = ${attemptId}::uuid
      `;
      return rows[0]?.id ?? "";
    });
    const detail = await as(fixture, fixture.instructorMembershipId, (tx) =>
      getGradingTaskDetail(tx, instructor, taskId),
    );
    expect(detail.data.answers[0]?.guidance).toEqual({
      rubric: SETUP.rubric,
      modelAnswer: SETUP.modelAnswer,
    });
    expect(detail.data.possiblePoints).toBe(25);

    // Marking it (even a low mark) completes the lesson.
    await as(fixture, fixture.instructorMembershipId, (tx) =>
      gradeGradingTask(tx, instructor, taskId, { score: 5, feedback: "Add your stops." }),
    );
    const after = await as(fixture, fixture.learnerMembershipId, (tx) =>
      getLessonForPlayer(tx, learner, lessonId),
    );
    expect(playerAssignment(after.data.content).quiz?.lastAttempt).toMatchObject({
      status: "GRADED",
      scorePercent: 20,
    });
    expect(after.data.progress?.status).toBe("completed");

    // The learner's result reads as an assignment, with the mark and the feedback.
    const result = await as(fixture, fixture.learnerMembershipId, (tx) =>
      getAttempt(tx, learner, attemptId),
    );
    expect(result.data).toMatchObject({
      assessmentType: "assignment",
      marking: { score: 5, possiblePoints: 25, feedback: "Add your stops." },
    });
  });

  it("is only for assignment lessons", async () => {
    const { fixture } = await setUp();
    const instructor = instructorCtx(fixture);
    const articleId = await as(fixture, fixture.instructorMembershipId, async (tx) => {
      const section = await createCourseModule(tx, instructor, fixture.draftCourseId, {
        title: "Reading",
      });
      const lesson = await createLesson(
        tx,
        instructor,
        section.data.id,
        createLessonBodySchema.parse({ title: "Notes", slug: "notes", lessonType: "article" }),
      );
      return lesson.data.id;
    });
    await expect(
      as(fixture, fixture.instructorMembershipId, (tx) =>
        putLessonAssignment(tx, instructor, articleId, SETUP),
      ),
    ).rejects.toThrow(/isn't an assignment lesson/);
  });
});

async function itemIdOf(tx: TenantTx, assessmentId: string): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ item_id: string }>>`
    select item_id::text from assessment_items where assessment_id = ${assessmentId}::uuid
  `;
  return rows[0]?.item_id ?? "";
}
