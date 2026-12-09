import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import { createCourseModule } from "../../../backend/apps/api/src/server/courses/course-authoring.service";
import {
  createLesson,
  getLessonForEditor,
  updateLesson,
} from "../../../backend/apps/api/src/server/lessons/lessons.service";
import {
  createLessonBodySchema,
  updateLessonBodySchema,
} from "../../../backend/apps/api/src/server/lessons/lesson-schemas";
import {
  authoringTenantTx,
  createCourseAuthoringFixture,
  instructorCtx,
} from "../../fixtures/course-authoring-fixture";

/**
 * QA S1.11 against Postgres: SCORM lessons aren't offered (D10), so the API
 * refuses to make one; and removing an audio, PDF or slides lesson's file
 * leaves the lesson's type alone.
 */
const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

describeWithDb("lesson types (S1.11)", () => {
  it("refuses a new SCORM lesson and turning a lesson into one", async () => {
    const fixture = await createCourseAuthoringFixture();
    const instructor = instructorCtx(fixture);

    await withTenantTx(authoringTenantTx(fixture), async (tx) => {
      const section = await createCourseModule(tx, instructor, fixture.draftCourseId, {
        title: "Basics",
      });

      await expect(
        createLesson(
          tx,
          instructor,
          section.data.id,
          createLessonBodySchema.parse({ title: "Package", lessonType: "scorm" }),
        ),
      ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });

      const audio = await createLesson(
        tx,
        instructor,
        section.data.id,
        createLessonBodySchema.parse({ title: "Market open", lessonType: "audio" }),
      );
      await expect(
        updateLesson(
          tx,
          instructor,
          audio.data.id,
          updateLessonBodySchema.parse({ lessonType: "scorm" }),
        ),
      ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });

      const unchanged = await getLessonForEditor(tx, instructor, audio.data.id);
      expect(unchanged.data.lessonType).toBe("audio");
    });
  });

  it("keeps an audio lesson's type when its file is removed", async () => {
    const fixture = await createCourseAuthoringFixture();
    const instructor = instructorCtx(fixture);

    await withTenantTx(authoringTenantTx(fixture), async (tx) => {
      const section = await createCourseModule(tx, instructor, fixture.draftCourseId, {
        title: "Basics",
      });
      const lesson = await createLesson(
        tx,
        instructor,
        section.data.id,
        createLessonBodySchema.parse({ title: "Market open", lessonType: "audio" }),
      );

      await updateLesson(
        tx,
        instructor,
        lesson.data.id,
        updateLessonBodySchema.parse({
          content: { primaryAssetReferenceId: null, primaryAssetFileName: null },
        }),
      );

      const after = await getLessonForEditor(tx, instructor, lesson.data.id);
      expect(after.data.lessonType).toBe("audio");
      expect(after.data.playerContent).toMatchObject({
        kind: "file",
        fileType: "audio",
        file: null,
      });
    });
  });
});
