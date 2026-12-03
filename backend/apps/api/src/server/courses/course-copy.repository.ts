import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";

/**
 * SQL for copying courses, sections and lessons (S3.9). Copies are always
 * drafts; positions are made room for in two steps because the position
 * indexes are not deferrable.
 */

/** Far above any real position, so a shifted block never meets an unshifted one. */
const LESSON_SHIFT = 2_000_000;
const MODULE_SHIFT = 10_000_000;

export type CopySourceCourse = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  status: string;
  metadataJson: Record<string, unknown> | null;
  createdByMembershipId: string | null;
};

export type CopySourceModule = {
  id: string;
  courseId: string;
  title: string;
  position: number;
  contentKind: string;
  scormPackageReferenceId: string | null;
  scormLaunchPath: string | null;
  scormVersion: string | null;
};

export type CopySourceLesson = {
  id: string;
  moduleId: string;
  slug: string;
  title: string;
  contentJson: Record<string, unknown> | null;
  videoProvider: string | null;
  videoUrl: string | null;
  durationSeconds: number | null;
  position: number;
};

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export const courseCopyRepository = {
  async findCourse(tx: TenantTx, courseId: string): Promise<CopySourceCourse | null> {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        slug: string;
        title: string;
        description: string | null;
        status: string;
        metadata_json: unknown;
        created_by_membership_id: string | null;
      }>
    >`
      select id::text, slug, title, description, status::text, metadata_json,
             created_by_membership_id::text
      from courses
      where id = ${courseId}::uuid and deleted_at is null
      limit 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      status: row.status,
      metadataJson: asObject(row.metadata_json),
      createdByMembershipId: row.created_by_membership_id,
    };
  },

  async listModules(tx: TenantTx, courseId: string): Promise<CopySourceModule[]> {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        course_id: string;
        title: string;
        position: number;
        content_kind: string;
        scorm_package_reference_id: string | null;
        scorm_launch_path: string | null;
        scorm_version: string | null;
      }>
    >`
      select id::text, course_id::text, title, position, content_kind::text,
             scorm_package_reference_id::text, scorm_launch_path, scorm_version
      from course_modules
      where course_id = ${courseId}::uuid and deleted_at is null
      order by position asc, created_at asc
    `;
    return rows.map((row) => ({
      id: row.id,
      courseId: row.course_id,
      title: row.title,
      position: row.position,
      contentKind: row.content_kind,
      scormPackageReferenceId: row.scorm_package_reference_id,
      scormLaunchPath: row.scorm_launch_path,
      scormVersion: row.scorm_version,
    }));
  },

  async findModule(tx: TenantTx, moduleId: string): Promise<CopySourceModule | null> {
    const rows = await tx.$queryRaw<Array<{ course_id: string }>>`
      select course_id::text from course_modules
      where id = ${moduleId}::uuid and deleted_at is null
      limit 1
    `;
    const courseId = rows[0]?.course_id;
    if (!courseId) return null;
    const modules = await this.listModules(tx, courseId);
    return modules.find((item) => item.id === moduleId) ?? null;
  },

  async listLessons(tx: TenantTx, moduleId: string): Promise<CopySourceLesson[]> {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        module_id: string;
        slug: string;
        title: string;
        content_json: unknown;
        video_provider: string | null;
        video_url: string | null;
        duration_seconds: number | null;
        position: number;
      }>
    >`
      select id::text, module_id::text, slug, title, content_json, video_provider,
             video_url, duration_seconds, position
      from lessons
      where module_id = ${moduleId}::uuid and deleted_at is null
      order by position asc, created_at asc
    `;
    return rows.map((row) => ({
      id: row.id,
      moduleId: row.module_id,
      slug: row.slug,
      title: row.title,
      contentJson: asObject(row.content_json),
      videoProvider: row.video_provider,
      videoUrl: row.video_url,
      durationSeconds: row.duration_seconds,
      position: row.position,
    }));
  },

  async lessonTitlesInModule(tx: TenantTx, moduleId: string): Promise<string[]> {
    const rows = await tx.$queryRaw<Array<{ title: string }>>`
      select title from lessons where module_id = ${moduleId}::uuid and deleted_at is null
    `;
    return rows.map((row) => row.title);
  },

  async moduleTitlesInCourse(tx: TenantTx, courseId: string): Promise<string[]> {
    const rows = await tx.$queryRaw<Array<{ title: string }>>`
      select title from course_modules where course_id = ${courseId}::uuid and deleted_at is null
    `;
    return rows.map((row) => row.title);
  },

  async lessonSlugsInModule(tx: TenantTx, moduleId: string): Promise<Set<string>> {
    const rows = await tx.$queryRaw<Array<{ slug: string }>>`
      select slug from lessons where module_id = ${moduleId}::uuid and deleted_at is null
    `;
    return new Set(rows.map((row) => row.slug));
  },

  async courseSlugTaken(tx: TenantTx, slug: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ taken: boolean }>>`
      select exists(select 1 from courses where slug = ${slug} and deleted_at is null) as taken
    `;
    return Boolean(rows[0]?.taken);
  },

  async insertCourse(
    tx: TenantTx,
    args: {
      slug: string;
      title: string;
      description: string | null;
      metadata: Record<string, unknown>;
      ownerMembershipId: string;
    },
  ): Promise<string> {
    const id = randomUUID();
    await tx.$executeRaw`
      insert into courses (
        id, tenant_id, slug, title, description, status, metadata_json,
        created_by_membership_id, created_at, updated_at
      )
      values (
        ${id}::uuid,
        current_setting('app.tenant_id', true)::uuid,
        ${args.slug},
        ${args.title},
        ${args.description},
        'DRAFT'::"PublishStatus",
        ${JSON.stringify(args.metadata)}::jsonb,
        ${args.ownerMembershipId}::uuid,
        now(),
        now()
      )
    `;
    return id;
  },

  async copyCourseTags(tx: TenantTx, sourceCourseId: string, courseId: string): Promise<void> {
    await tx.$executeRaw`
      insert into course_tags (id, tenant_id, course_id, tag_id, created_at)
      select gen_random_uuid(), tenant_id, ${courseId}::uuid, tag_id, now()
      from course_tags
      where course_id = ${sourceCourseId}::uuid
      on conflict do nothing
    `;
  },

  /** Inserts a draft section; `position` must be free. */
  async insertModule(
    tx: TenantTx,
    args: {
      courseId: string;
      title: string;
      position: number;
      contentKind: string;
      scormPackageReferenceId: string | null;
      scormLaunchPath: string | null;
      scormVersion: string | null;
    },
  ): Promise<string> {
    const id = randomUUID();
    await tx.$executeRaw`
      insert into course_modules (
        id, tenant_id, course_id, title, position, status, content_kind,
        scorm_package_reference_id, scorm_launch_path, scorm_version, created_at, updated_at
      )
      values (
        ${id}::uuid,
        current_setting('app.tenant_id', true)::uuid,
        ${args.courseId}::uuid,
        ${args.title},
        ${args.position},
        'DRAFT'::"PublishStatus",
        ${args.contentKind}::"CourseModuleContentKind",
        ${args.scormPackageReferenceId}::uuid,
        ${args.scormLaunchPath},
        ${args.scormVersion},
        now(),
        now()
      )
    `;
    return id;
  },

  /** Frees `after + 1` in a course's sections (deleted ones keep their places too). */
  async makeRoomForModuleAfter(tx: TenantTx, courseId: string, after: number): Promise<void> {
    await tx.$executeRaw`
      update course_modules set position = position + ${MODULE_SHIFT}, updated_at = now()
      where course_id = ${courseId}::uuid and position > ${after} and position < ${MODULE_SHIFT}
    `;
    await tx.$executeRaw`
      update course_modules set position = position - ${MODULE_SHIFT} + 1
      where course_id = ${courseId}::uuid and position >= ${MODULE_SHIFT}
    `;
  },

  async nextModulePosition(tx: TenantTx, courseId: string): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ max_position: number | null }>>`
      select max(position) as max_position from course_modules where course_id = ${courseId}::uuid
    `;
    return (rows[0]?.max_position ?? 0) + 1;
  },

  /** Frees `after + 1` among a section's lessons (only live rows hold places). */
  async makeRoomForLessonAfter(tx: TenantTx, moduleId: string, after: number): Promise<void> {
    await tx.$executeRaw`
      update lessons set position = position + ${LESSON_SHIFT}, updated_at = now()
      where module_id = ${moduleId}::uuid and deleted_at is null and position > ${after}
    `;
    await tx.$executeRaw`
      update lessons set position = position - ${LESSON_SHIFT} + 1
      where module_id = ${moduleId}::uuid and deleted_at is null and position >= ${LESSON_SHIFT}
    `;
  },

  async insertLesson(
    tx: TenantTx,
    args: {
      id: string;
      moduleId: string;
      slug: string;
      title: string;
      contentJson: Record<string, unknown> | null;
      videoProvider: string | null;
      videoUrl: string | null;
      durationSeconds: number | null;
      position: number;
    },
  ): Promise<void> {
    await tx.$executeRaw`
      insert into lessons (
        id, tenant_id, module_id, slug, title, content_json, video_provider, video_url,
        duration_seconds, position, status, created_at, updated_at
      )
      values (
        ${args.id}::uuid,
        current_setting('app.tenant_id', true)::uuid,
        ${args.moduleId}::uuid,
        ${args.slug},
        ${args.title},
        ${args.contentJson == null ? null : JSON.stringify(args.contentJson)}::jsonb,
        ${args.videoProvider},
        ${args.videoUrl},
        ${args.durationSeconds},
        ${args.position},
        'DRAFT'::"PublishStatus",
        now(),
        now()
      )
    `;
  },

  async listLessonAssets(
    tx: TenantTx,
    lessonId: string,
  ): Promise<
    Array<{
      assetType: string;
      provider: string;
      objectKeyOrUrl: string;
      metadataJson: unknown;
    }>
  > {
    const rows = await tx.$queryRaw<
      Array<{
        asset_type: string;
        provider: string;
        object_key_or_url: string;
        metadata_json: unknown;
      }>
    >`
      select asset_type, provider, object_key_or_url, metadata_json
      from lesson_assets
      where lesson_id = ${lessonId}::uuid and deleted_at is null
      order by created_at asc
    `;
    return rows.map((row) => ({
      assetType: row.asset_type,
      provider: row.provider,
      objectKeyOrUrl: row.object_key_or_url,
      metadataJson: row.metadata_json,
    }));
  },

  async insertLessonAsset(
    tx: TenantTx,
    args: {
      lessonId: string;
      assetType: string;
      provider: string;
      objectKeyOrUrl: string;
      metadataJson: unknown;
    },
  ): Promise<void> {
    await tx.$executeRaw`
      insert into lesson_assets (
        id, tenant_id, lesson_id, asset_type, provider, object_key_or_url, metadata_json, created_at
      )
      values (
        gen_random_uuid(),
        current_setting('app.tenant_id', true)::uuid,
        ${args.lessonId}::uuid,
        ${args.assetType},
        ${args.provider},
        ${args.objectKeyOrUrl},
        ${args.metadataJson == null ? null : JSON.stringify(args.metadataJson)}::jsonb,
        now()
      )
    `;
  },

  async copyLessonTags(tx: TenantTx, sourceLessonId: string, lessonId: string): Promise<void> {
    await tx.$executeRaw`
      insert into lesson_tags (id, tenant_id, lesson_id, tag_id, created_at)
      select gen_random_uuid(), tenant_id, ${lessonId}::uuid, tag_id, now()
      from lesson_tags
      where lesson_id = ${sourceLessonId}::uuid
      on conflict do nothing
    `;
  },

  /**
   * A new record for the same stored file, owned by the copy. Only a ready file
   * that belongs to `ownerId` is copied; null otherwise. The file itself is
   * shared: nothing deletes a ready lesson file or course image from storage.
   */
  async copyStorageReference(
    tx: TenantTx,
    args: { referenceId: string; ownerId: string; newOwnerId: string },
  ): Promise<string | null> {
    const id = randomUUID();
    const inserted = await tx.$executeRaw`
      insert into storage_references (
        id, tenant_id, bucket, object_key, purpose, resource_type, resource_id, file_name,
        content_type, size_bytes, checksum_sha256, visibility, status, created_at, updated_at
      )
      select
        ${id}::uuid, tenant_id, bucket, object_key, purpose, resource_type,
        ${args.newOwnerId}::uuid, file_name, content_type, size_bytes, checksum_sha256,
        visibility, status, now(), now()
      from storage_references
      where id = ${args.referenceId}::uuid
        and resource_id = ${args.ownerId}::uuid
        and status = 'READY'
        and deleted_at is null
    `;
    return inserted > 0 ? id : null;
  },

  async findAssessment(
    tx: TenantTx,
    assessmentId: string,
  ): Promise<{ id: string; assessmentType: string; configJson: unknown } | null> {
    const rows = await tx.$queryRaw<
      Array<{ id: string; assessment_type: string; config_json: unknown }>
    >`
      select id::text, assessment_type, config_json
      from assessments
      where id = ${assessmentId}::uuid and deleted_at is null
      limit 1
    `;
    const row = rows[0];
    return row
      ? { id: row.id, assessmentType: row.assessment_type, configJson: row.config_json }
      : null;
  },

  /** A draft copy of a lesson's quiz: same settings, same questions and marks. */
  async copyAssessment(
    tx: TenantTx,
    args: {
      sourceId: string;
      title: string;
      slug: string;
      configJson: Record<string, unknown>;
    },
  ): Promise<string> {
    const id = randomUUID();
    await tx.$executeRaw`
      insert into assessments (
        id, tenant_id, slug, title, assessment_type, status, config_json, created_at, updated_at
      )
      select ${id}::uuid, tenant_id, ${args.slug}, ${args.title}, assessment_type, 'DRAFT',
             ${JSON.stringify(args.configJson)}::jsonb, now(), now()
      from assessments
      where id = ${args.sourceId}::uuid
    `;
    await tx.$executeRaw`
      insert into assessment_items (
        id, tenant_id, assessment_id, item_id, position, points, config_json, created_at
      )
      select gen_random_uuid(), tenant_id, ${id}::uuid, item_id, position, points, config_json, now()
      from assessment_items
      where assessment_id = ${args.sourceId}::uuid
    `;
    return id;
  },

  async countAssessmentItems(tx: TenantTx, assessmentId: string): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ count: number }>>`
      select count(*)::int as count from assessment_items where assessment_id = ${assessmentId}::uuid
    `;
    return rows[0]?.count ?? 0;
  },

  /** Lessons a layout added to this course, with what decides whether they're filled in. */
  async listLayoutLessons(
    tx: TenantTx,
    courseId: string,
  ): Promise<
    Array<{
      id: string;
      title: string;
      contentJson: Record<string, unknown> | null;
      videoUrl: string | null;
      videoProvider: string | null;
    }>
  > {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        title: string;
        content_json: unknown;
        video_url: string | null;
        video_provider: string | null;
      }>
    >`
      select l.id::text, l.title, l.content_json, l.video_url, l.video_provider
      from lessons l
      inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
      where m.course_id = ${courseId}::uuid
        and m.deleted_at is null
        and l.deleted_at is null
        and l.content_json->>'fromLayout' = 'true'
      order by m.position asc, l.position asc
    `;
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      contentJson: asObject(row.content_json),
      videoUrl: row.video_url,
      videoProvider: row.video_provider,
    }));
  },
};
