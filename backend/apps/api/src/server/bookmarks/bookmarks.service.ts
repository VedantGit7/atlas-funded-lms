import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import {
  lessonBookmarkResponseSchema,
  myBookmarksQuerySchema,
  myBookmarksResponseSchema,
  saveBookmarkBodySchema,
} from "./bookmarks.schemas";

/**
 * Saved lessons (competitor plan #9). The lesson routes' resource loader has
 * already checked the learner can read the lesson; the list shows only saved
 * lessons that are still published, in courses the learner is enrolled in.
 */

async function stateOf(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  const rows = await tx.$queryRaw<Array<{ note: string | null }>>`
    select note from lesson_bookmarks
    where membership_id = ${ctx.actorMembershipId}::uuid and lesson_id = ${lessonId}::uuid
    limit 1
  `;
  const row = rows[0];
  return lessonBookmarkResponseSchema.parse({
    data: { lessonId, saved: row !== undefined, note: row?.note ?? null },
  });
}

export async function getLessonBookmark(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  return stateOf(tx, ctx, lessonId);
}

/** Saves the lesson, or updates the note of a saved one. */
export async function saveLessonBookmark(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  rawBody: unknown,
) {
  const body = saveBookmarkBodySchema.parse(rawBody ?? {});
  const note = body.note?.trim() || null;
  await tx.$executeRaw`
    insert into lesson_bookmarks (id, tenant_id, membership_id, lesson_id, note)
    values (
      ${randomUUID()}::uuid,
      app.current_tenant_id(),
      ${ctx.actorMembershipId}::uuid,
      ${lessonId}::uuid,
      ${note}
    )
    on conflict (tenant_id, membership_id, lesson_id) do nothing
  `;
  if (body.note !== undefined) {
    await tx.$executeRaw`
      update lesson_bookmarks set note = ${note}, updated_at = now()
      where membership_id = ${ctx.actorMembershipId}::uuid and lesson_id = ${lessonId}::uuid
    `;
  }
  return stateOf(tx, ctx, lessonId);
}

export async function removeLessonBookmark(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  await tx.$executeRaw`
    delete from lesson_bookmarks
    where membership_id = ${ctx.actorMembershipId}::uuid and lesson_id = ${lessonId}::uuid
  `;
  return stateOf(tx, ctx, lessonId);
}

export async function listMyBookmarks(tx: TenantTx, ctx: ServiceCtx, rawQuery: unknown) {
  const query = myBookmarksQuerySchema.parse(rawQuery ?? {});
  const like = query.q ? `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      lesson_id: string;
      lesson_title: string;
      course_id: string;
      course_title: string;
      module_title: string;
      note: string | null;
      created_at: Date;
    }>
  >`
    select b.id::text, l.id::text as lesson_id, l.title as lesson_title,
           c.id::text as course_id, c.title as course_title, m.title as module_title,
           b.note, b.created_at
    from lesson_bookmarks b
    join lessons l on l.id = b.lesson_id
    join course_modules m on m.id = l.module_id
    join courses c on c.id = m.course_id
    where b.membership_id = ${ctx.actorMembershipId}::uuid
      and l.status = 'PUBLISHED'
      and exists (
        select 1 from enrollments e
        where e.course_id = c.id
          and e.membership_id = ${ctx.actorMembershipId}::uuid
          and e.status = 'active'
      )
      and (
        ${like}::text is null
        or l.title ilike ${like}
        or c.title ilike ${like}
        or coalesce(b.note, '') ilike ${like}
      )
    order by b.created_at desc
    limit 200
  `;
  return myBookmarksResponseSchema.parse({
    data: {
      items: rows.map((row) => ({
        id: row.id,
        lessonId: row.lesson_id,
        lessonTitle: row.lesson_title,
        courseId: row.course_id,
        courseTitle: row.course_title,
        moduleTitle: row.module_title,
        note: row.note,
        savedAt: row.created_at.toISOString(),
      })),
    },
  });
}
