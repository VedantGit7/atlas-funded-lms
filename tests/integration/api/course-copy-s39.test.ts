import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import {
  createCourseDraft,
  createCourseModule,
  listStudioCourses,
  submitCourseForReview,
} from "../../../backend/apps/api/src/server/courses/course-authoring.service";
import { createCourseBodySchema } from "../../../backend/apps/api/src/server/courses/course-authoring-schemas";
import {
  duplicateCourse,
  duplicateLesson,
  duplicateModule,
} from "../../../backend/apps/api/src/server/courses/course-copy.service";
import { createLesson } from "../../../backend/apps/api/src/server/lessons/lessons.service";
import { createLessonBodySchema } from "../../../backend/apps/api/src/server/lessons/lesson-schemas";
import { putLessonQuiz } from "../../../backend/apps/api/src/server/lessons/lesson-quiz.service";
import { saveLessonLiveClass } from "../../../backend/apps/api/src/server/lessons/lesson-live-class.service";
import { utcToWallTime } from "../../../backend/apps/api/src/server/lessons/live-class.contract";
import {
  authoringTenantTx,
  createCourseAuthoringFixture,
  instructorCtx,
  otherInstructorCtx,
  type CourseAuthoringFixture,
} from "../../fixtures/course-authoring-fixture";

/**
 * QA remediation S3.9 (review 1 section 6.1): duplicate a course, a section
 * or a lesson; save a course as a template and start courses from templates;
 * start a course from a ready-made layout.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const asInstructor = <T>(fixture: CourseAuthoringFixture, run: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(authoringTenantTx(fixture), run);

const asOtherInstructor = <T>(fixture: CourseAuthoringFixture, run: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(authoringTenantTx(fixture, fixture.otherInstructorMembershipId), run);

async function insertFile(
  tx: TenantTx,
  fixture: CourseAuthoringFixture,
  args: { ownerId: string; purpose: string; resourceType: string; contentType: string },
): Promise<string> {
  const id = randomUUID();
  await tx.$executeRaw`
    insert into storage_references (
      id, tenant_id, bucket, object_key, purpose, resource_type, resource_id, file_name,
      content_type, size_bytes, visibility, status, created_at, updated_at
    )
    values (
      ${id}::uuid, ${fixture.tenantId}::uuid, 'test-bucket', ${`objects/${id}`}, ${args.purpose},
      ${args.resourceType}, ${args.ownerId}::uuid, 'file.bin', ${args.contentType}, 1024,
      'private', 'READY', now(), now()
    )
  `;
  return id;
}

async function insertQuestion(tx: TenantTx, fixture: CourseAuthoringFixture): Promise<string> {
  const itemId = randomUUID();
  await tx.$executeRaw`
    insert into items (id, tenant_id, item_type_key, stem_json, explanation_json, status, tags,
                       created_by_membership_id, created_at, updated_at)
    values (${itemId}::uuid, ${fixture.tenantId}::uuid, 'mcq_single',
            ${JSON.stringify({ stem: "Which?" })}::jsonb,
            ${JSON.stringify({ answerKey: { correctOptionId: randomUUID() } })}::jsonb,
            'DRAFT', '{}'::text[], ${fixture.instructorMembershipId}::uuid, now(), now())
  `;
  return itemId;
}

/** The fixture's draft course with a section of every kind of lesson worth copying. */
async function buildCourse(fixture: CourseAuthoringFixture) {
  const ctx = instructorCtx(fixture);
  return asInstructor(fixture, async (tx) => {
    const courseId = fixture.draftCourseId;
    const section = await createCourseModule(tx, ctx, courseId, { title: "Basics" });
    const moduleId = section.data.id;
    const lesson = async (title: string, slug: string, lessonType: string) =>
      (
        await createLesson(
          tx,
          ctx,
          moduleId,
          createLessonBodySchema.parse({ title, slug, lessonType }),
        )
      ).data.id;

    const articleId = await lesson("Reading charts", "reading-charts", "article");
    const imageId = await insertFile(tx, fixture, {
      ownerId: articleId,
      purpose: "lesson.asset",
      resourceType: "lesson",
      contentType: "image/png",
    });
    await tx.$executeRaw`
      update lessons
      set content_json = content_json || ${JSON.stringify({
        body: `Look: ![chart](asset:${imageId}) and read on.`,
        learnersNotifiedAt: "2026-12-01T00:00:00.000Z",
        discussionPostId: randomUUID(),
      })}::jsonb
      where id = ${articleId}::uuid
    `;

    const pdfId = await lesson("Workbook", "workbook", "pdf");
    const fileId = await insertFile(tx, fixture, {
      ownerId: pdfId,
      purpose: "lesson.asset",
      resourceType: "lesson",
      contentType: "application/pdf",
    });
    await tx.$executeRaw`
      update lessons
      set content_json = content_json || ${JSON.stringify({ primaryAssetReferenceId: fileId })}::jsonb
      where id = ${pdfId}::uuid
    `;
    const attachmentId = await insertFile(tx, fixture, {
      ownerId: pdfId,
      purpose: "lesson.attachment",
      resourceType: "lesson",
      contentType: "application/pdf",
    });
    await tx.$executeRaw`
      insert into lesson_assets (id, tenant_id, lesson_id, asset_type, provider, object_key_or_url, metadata_json, created_at)
      values (gen_random_uuid(), ${fixture.tenantId}::uuid, ${pdfId}::uuid, 'document', 'r2',
              ${attachmentId}, '{"fileName":"extra.pdf"}'::jsonb, now()),
             (gen_random_uuid(), ${fixture.tenantId}::uuid, ${pdfId}::uuid, 'link', 'external',
              'https://example.org/reading', null, now())
    `;

    const quizId = await lesson("Check yourself", "check-yourself", "section_quiz");
    const questions = [await insertQuestion(tx, fixture), await insertQuestion(tx, fixture)];
    await putLessonQuiz(tx, ctx, quizId, {
      settings: {
        attemptsAllowed: 2,
        timeLimitSeconds: null,
        passMarkPercent: 60,
        shuffleItems: false,
        shuffleOptions: false,
        showAnswersPolicy: "after_submit",
        questionsPerAttempt: null,
        negativeMarkPercent: 0,
      },
      questions: questions.map((itemId) => ({ itemId, points: 2 })),
    });

    const liveId = await lesson("Weekly call", "weekly-call", "live");
    const start = utcToWallTime(new Date(Date.now() + 3 * 24 * 3600_000), "UTC");
    await saveLessonLiveClass(tx, ctx, liveId, {
      date: start.date,
      time: start.time,
      timeZone: "UTC",
      durationMinutes: 45,
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      recordingUrl: null,
      instructions: null,
      reminders: ["1h"],
    });

    const coverId = await insertFile(tx, fixture, {
      ownerId: courseId,
      purpose: "course.cover",
      resourceType: "course",
      contentType: "image/png",
    });
    await tx.$executeRaw`
      update courses
      set metadata_json = coalesce(metadata_json, '{}'::jsonb) || ${JSON.stringify({
        coverAssetId: coverId,
        coverKey: `/api/v1/public/course-covers/${coverId}`,
        shortDescription: "Learn to read charts.",
        tags: { category: "technical-analysis", faqs: [{ question: "Q?", answer: "A." }] },
      })}::jsonb
      where id = ${courseId}::uuid
    `;

    return { courseId, moduleId, articleId, pdfId, quizId, liveId, imageId, fileId, coverId };
  });
}

type LessonRow = {
  id: string;
  title: string;
  position: number;
  status: string;
  content_json: Record<string, unknown>;
};

const lessonsOf = (tx: TenantTx, courseId: string) =>
  tx.$queryRaw<LessonRow[]>`
    select l.id::text, l.title, l.position, l.status::text, l.content_json
    from lessons l join course_modules m on m.id = l.module_id
    where m.course_id = ${courseId}::uuid and l.deleted_at is null and m.deleted_at is null
    order by m.position, l.position
  `;

const referenceOf = async (tx: TenantTx, id: unknown) =>
  (
    await tx.$queryRaw<Array<{ resource_id: string; object_key: string; purpose: string }>>`
      select resource_id::text, object_key, purpose from storage_references where id = ${String(id)}::uuid
    `
  )[0];

describeWithDb("S3.9 copying courses, sections and lessons", () => {
  it("duplicates a course with everything authored and nothing learners did", async () => {
    const fixture = await createCourseAuthoringFixture();
    const source = await buildCourse(fixture);

    const copied = await asInstructor(fixture, (tx) =>
      duplicateCourse(tx, instructorCtx(fixture), source.courseId, {}),
    );
    expect(copied.data.isTemplate).toBe(false);
    expect(copied.data.sections).toBe(1);
    expect(copied.data.lessons).toBe(4);

    await asInstructor(fixture, async (tx) => {
      const [course] = await tx.$queryRaw<
        Array<{
          title: string;
          status: string;
          created_by: string;
          metadata_json: Record<string, unknown>;
        }>
      >`
        select title, status::text, created_by_membership_id::text as created_by, metadata_json
        from courses where id = ${copied.data.id}::uuid
      `;
      const [original] = await tx.$queryRaw<Array<{ title: string }>>`
        select title from courses where id = ${source.courseId}::uuid
      `;
      expect(course?.title).toBe(`${original?.title ?? ""} (copy)`);
      expect(course?.status).toBe("DRAFT");
      expect(course?.created_by).toBe(fixture.instructorMembershipId);
      expect(course?.metadata_json["shortDescription"]).toBe("Learn to read charts.");
      expect(course?.metadata_json["tags"]).toMatchObject({ category: "technical-analysis" });
      expect(course?.metadata_json["template"]).toBeUndefined();

      // The image has its own record for the same stored file.
      const coverId = course?.metadata_json["coverAssetId"];
      expect(coverId).not.toBe(source.coverId);
      expect(course?.metadata_json["coverKey"]).toBe(
        `/api/v1/public/course-covers/${String(coverId)}`,
      );
      const cover = await referenceOf(tx, coverId);
      expect(cover).toMatchObject({
        resource_id: copied.data.id,
        object_key: `objects/${source.coverId}`,
      });

      const lessons = await lessonsOf(tx, copied.data.id);
      expect(lessons.map((lesson) => lesson.title)).toEqual([
        "Reading charts",
        "Workbook",
        "Check yourself",
        "Weekly call",
      ]);
      expect(lessons.every((lesson) => lesson.status === "DRAFT")).toBe(true);
      const [article, pdf, quiz, live] = lessons;
      if (!article || !pdf || !quiz || !live) throw new Error("missing copied lessons");

      // The article's image is the copy's own; its notice mark and thread stay behind.
      expect(article.content_json["learnersNotifiedAt"]).toBeUndefined();
      expect(article.content_json["discussionPostId"]).toBeUndefined();
      const imageMatch = /asset:([0-9a-f-]{36})/.exec(String(article.content_json["body"]));
      expect(imageMatch?.[1]).toBeDefined();
      expect(imageMatch?.[1]).not.toBe(source.imageId);
      expect(await referenceOf(tx, imageMatch?.[1])).toMatchObject({
        resource_id: article.id,
        object_key: `objects/${source.imageId}`,
      });

      // The file lesson's file and attachments.
      const file = await referenceOf(tx, pdf.content_json["primaryAssetReferenceId"]);
      expect(file).toMatchObject({ resource_id: pdf.id, object_key: `objects/${source.fileId}` });
      const assets = await tx.$queryRaw<Array<{ object_key_or_url: string; asset_type: string }>>`
        select object_key_or_url, asset_type from lesson_assets
        where lesson_id = ${pdf.id}::uuid order by asset_type
      `;
      expect(assets).toHaveLength(2);
      const document = assets.find((asset) => asset.asset_type === "document");
      expect((await referenceOf(tx, document?.object_key_or_url))?.resource_id).toBe(pdf.id);
      expect(assets.find((asset) => asset.asset_type === "link")?.object_key_or_url).toBe(
        "https://example.org/reading",
      );

      // The quiz is the copy's own: same settings and questions, a draft, no attempts.
      const [sourceQuiz] = await tx.$queryRaw<Array<{ content_json: Record<string, unknown> }>>`
        select content_json from lessons where id = ${source.quizId}::uuid
      `;
      const quizId = String(quiz.content_json["assessmentId"]);
      expect(quizId).not.toBe(String(sourceQuiz?.content_json["assessmentId"]));
      const [assessment] = await tx.$queryRaw<
        Array<{
          title: string;
          status: string;
          assessment_type: string;
          config_json: Record<string, unknown>;
          items: number;
        }>
      >`
        select a.title, a.status::text, a.assessment_type, a.config_json,
               (select count(*)::int from assessment_items ai where ai.assessment_id = a.id) as items
        from assessments a where a.id = ${quizId}::uuid
      `;
      expect(assessment).toMatchObject({
        title: "Check yourself",
        status: "DRAFT",
        assessment_type: "section_quiz",
        items: 2,
      });
      expect(assessment?.config_json["passMarkPercent"]).toBe(60);

      // The live class keeps its time and gets its own live_sessions row.
      const sessions = await tx.$queryRaw<Array<{ course_id: string }>>`
        select course_id::text from live_sessions where metadata_json->>'lessonId' = ${live.id}
      `;
      expect(sessions).toEqual([{ course_id: copied.data.id }]);

      const enrolments = await tx.$queryRaw<Array<{ count: number }>>`
        select count(*)::int as count from enrollments where course_id = ${copied.data.id}::uuid
      `;
      expect(enrolments[0]?.count).toBe(0);

      const audits = await tx.$queryRaw<Array<{ action: string }>>`
        select action from audit_entries where target_id = ${copied.data.id}
      `;
      expect(audits.map((row) => row.action)).toContain("course.duplicated");
    });

    // Another instructor can't copy a course they can't manage.
    await expect(
      asOtherInstructor(fixture, (tx) =>
        duplicateCourse(tx, otherInstructorCtx(fixture), source.courseId, {}),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("keeps templates apart, never publishes them, and starts courses from them", async () => {
    const fixture = await createCourseAuthoringFixture();
    const source = await buildCourse(fixture);

    const template = await asInstructor(fixture, (tx) =>
      duplicateCourse(tx, instructorCtx(fixture), source.courseId, {
        asTemplate: true,
        title: "Chart reading template",
      }),
    );
    expect(template.data).toMatchObject({ isTemplate: true, title: "Chart reading template" });

    await asInstructor(fixture, async (tx) => {
      // A template schedules no live classes.
      const sessions = await tx.$queryRaw<unknown[]>`
        select 1 from live_sessions s join lessons l on l.id::text = s.metadata_json->>'lessonId'
        join course_modules m on m.id = l.module_id where m.course_id = ${template.data.id}::uuid
      `;
      expect(sessions).toHaveLength(0);
    });

    // Every author sees the academy's templates; the course list leaves them out.
    const templates = await asOtherInstructor(fixture, (tx) =>
      listStudioCourses(tx, otherInstructorCtx(fixture), {
        view: "studio",
        limit: 100,
        sort: "updated_desc",
        kind: "templates",
      }),
    );
    expect(templates.data.items.map((item) => item.id)).toContain(template.data.id);
    expect(templates.data.items.every((item) => item.isTemplate)).toBe(true);
    const courses = await asInstructor(fixture, (tx) =>
      listStudioCourses(tx, instructorCtx(fixture), {
        view: "studio",
        limit: 100,
        sort: "updated_desc",
        kind: "courses",
      }),
    );
    expect(courses.data.items.map((item) => item.id)).not.toContain(template.data.id);

    await expect(
      asInstructor(fixture, (tx) =>
        submitCourseForReview(tx, instructorCtx(fixture), template.data.id, {}),
      ),
    ).rejects.toMatchObject({ status: 409 });

    // Another instructor starts their own course from it, with its own details.
    const started = await asOtherInstructor(fixture, (tx) =>
      duplicateCourse(tx, otherInstructorCtx(fixture), template.data.id, {
        title: "Chart reading, spring cohort",
        shortDescription: "Spring cohort.",
        description: "For the spring cohort.",
        instructorMembershipIds: [fixture.otherInstructorMembershipId],
      }),
    );
    expect(started.data).toMatchObject({ isTemplate: false, lessons: 4 });

    await asOtherInstructor(fixture, async (tx) => {
      const [course] = await tx.$queryRaw<
        Array<{ description: string; created_by: string; metadata_json: Record<string, unknown> }>
      >`
        select description, created_by_membership_id::text as created_by, metadata_json
        from courses where id = ${started.data.id}::uuid
      `;
      expect(course?.description).toBe("For the spring cohort.");
      expect(course?.created_by).toBe(fixture.otherInstructorMembershipId);
      expect(course?.metadata_json["template"]).toBeUndefined();
      expect(course?.metadata_json["shortDescription"]).toBe("Spring cohort.");
      expect(course?.metadata_json["tags"]).toMatchObject({
        category: "technical-analysis",
        instructorMembershipIds: [fixture.otherInstructorMembershipId],
      });
      const sessions = await tx.$queryRaw<unknown[]>`
        select 1 from live_sessions where course_id = ${started.data.id}::uuid
      `;
      expect(sessions).toHaveLength(1);
      const audits = await tx.$queryRaw<Array<{ action: string }>>`
        select action from audit_entries where target_id = ${started.data.id}
      `;
      expect(audits.map((row) => row.action)).toContain("course.created_from_template");
    });
  });

  it("duplicates lessons and sections in place and copies lessons to other courses", async () => {
    const fixture = await createCourseAuthoringFixture();
    const source = await buildCourse(fixture);
    const ctx = instructorCtx(fixture);

    const first = await asInstructor(fixture, (tx) => duplicateLesson(tx, ctx, source.pdfId, {}));
    expect(first.data).toMatchObject({ title: "Workbook (copy)", position: 3 });
    const second = await asInstructor(fixture, (tx) => duplicateLesson(tx, ctx, source.pdfId, {}));
    expect(second.data).toMatchObject({ title: "Workbook (copy 2)", position: 3 });

    await asInstructor(fixture, async (tx) => {
      const lessons = await lessonsOf(tx, source.courseId);
      expect(lessons.map((lesson) => `${String(lesson.position)} ${lesson.title}`)).toEqual([
        "1 Reading charts",
        "2 Workbook",
        "3 Workbook (copy 2)",
        "4 Workbook (copy)",
        "5 Check yourself",
        "6 Weekly call",
      ]);
    });

    // To another course of theirs: same title, at the end.
    const other = await asInstructor(fixture, async (tx) => {
      const course = await createCourseDraft(
        tx,
        ctx,
        createCourseBodySchema.parse({ title: `Second course ${randomUUID().slice(0, 8)}` }),
      );
      const section = await createCourseModule(tx, ctx, course.data.id, { title: "Extras" });
      return { courseId: course.data.id, moduleId: section.data.id };
    });
    const moved = await asInstructor(fixture, (tx) =>
      duplicateLesson(tx, ctx, source.quizId, { targetModuleId: other.moduleId }),
    );
    expect(moved.data).toMatchObject({
      title: "Check yourself",
      courseId: other.courseId,
      position: 1,
    });

    // Not into a course they can't edit.
    const foreign = await asOtherInstructor(fixture, async (tx) => {
      const course = await createCourseDraft(
        tx,
        otherInstructorCtx(fixture),
        createCourseBodySchema.parse({ title: `Foreign course ${randomUUID().slice(0, 8)}` }),
      );
      return (
        await createCourseModule(tx, otherInstructorCtx(fixture), course.data.id, {
          title: "Theirs",
        })
      ).data.id;
    });
    await expect(
      asInstructor(fixture, (tx) =>
        duplicateLesson(tx, ctx, source.pdfId, { targetModuleId: foreign }),
      ),
    ).rejects.toMatchObject({ status: 404 });

    // A section, with its lessons, right after itself.
    const section = await asInstructor(fixture, (tx) => duplicateModule(tx, ctx, source.moduleId));
    expect(section.data).toMatchObject({ title: "Basics (copy)", lessons: 6 });
    await asInstructor(fixture, async (tx) => {
      const modules = await tx.$queryRaw<Array<{ title: string; status: string }>>`
        select title, status::text from course_modules
        where course_id = ${source.courseId}::uuid and deleted_at is null order by position
      `;
      expect(modules.map((item) => item.title)).toEqual(["Basics", "Basics (copy)"]);
      expect(modules[1]?.status).toBe("DRAFT");
    });
  });

  it("starts a course from a layout and won't submit it while its lessons are empty", async () => {
    const fixture = await createCourseAuthoringFixture();
    const ctx = instructorCtx(fixture);

    const created = await asInstructor(fixture, (tx) =>
      createCourseDraft(
        tx,
        ctx,
        createCourseBodySchema.parse({
          title: `Mini ${randomUUID().slice(0, 8)}`,
          layout: "mini_course",
        }),
      ),
    );
    const courseId = created.data.id;

    const lessons = await asInstructor(fixture, (tx) => lessonsOf(tx, courseId));
    expect(lessons.map((lesson) => [lesson.title, lesson.content_json["type"]])).toEqual([
      ["Welcome", "article"],
      ["Lesson 1", "video"],
      ["Lesson 2", "video"],
      ["Lesson 3", "video"],
      ["Check your understanding", "section_quiz"],
      ["What's next", "article"],
    ]);
    expect(lessons.every((lesson) => lesson.content_json["fromLayout"] === true)).toBe(true);

    await expect(
      asInstructor(fixture, (tx) => submitCourseForReview(tx, ctx, courseId, {})),
    ).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('"Welcome", "Lesson 1", "Lesson 2" and 3 more'),
    });

    // Fill in the articles and videos, delete the quiz: then it can go to review.
    await asInstructor(fixture, async (tx) => {
      for (const lesson of lessons) {
        const type = lesson.content_json["type"];
        if (type === "article") {
          await tx.$executeRaw`
            update lessons set content_json = content_json || '{"body":"Hello."}'::jsonb
            where id = ${lesson.id}::uuid
          `;
        } else if (type === "video") {
          await tx.$executeRaw`
            update lessons set video_provider = 'youtube',
                               video_url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
            where id = ${lesson.id}::uuid
          `;
        }
      }
    });
    const quiz = lessons.find((lesson) => lesson.content_json["type"] === "section_quiz");
    await expect(
      asInstructor(fixture, (tx) => submitCourseForReview(tx, ctx, courseId, {})),
    ).rejects.toMatchObject({
      message: expect.stringContaining('"Check your understanding" is still empty'),
    });
    await asInstructor(
      fixture,
      (tx) =>
        tx.$executeRaw`update lessons set deleted_at = now(), position = position + 1000000 where id = ${quiz?.id ?? ""}::uuid`,
    );
    const submitted = await asInstructor(fixture, (tx) =>
      submitCourseForReview(tx, ctx, courseId, {}),
    );
    expect(submitted.data.status).toBe("REVIEW");
  });
});
