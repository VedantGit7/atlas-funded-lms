import type { TenantTx } from "@atlas/db";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { drillSettingsSchema } from "./drills.schemas";

/**
 * A lesson whose drill completes it (competitor plan #13): like a quiz lesson,
 * passing the drill completes the lesson and "Mark complete" waits for a pass.
 * Kept apart from drills.service so lesson progress can read it without a
 * circular import.
 */
export type LessonDrillGate = { required: boolean; passed: boolean };

const NO_GATE: LessonDrillGate = { required: false, passed: false };

/** The gate for a drill already read (null: the lesson has no drill). */
export function lessonDrillGateOf(
  drill: { isEnabled: boolean; settingsJson: unknown; passed: boolean } | null,
): LessonDrillGate {
  if (!drill?.isEnabled) return NO_GATE;
  const settings = drillSettingsSchema.safeParse(drill.settingsJson);
  if (!settings.success || !settings.data.passCompletesLesson) return NO_GATE;
  return { required: true, passed: drill.passed };
}

export async function findLessonDrillGate(
  tx: TenantTx,
  args: { lessonId: string; membershipId: string },
): Promise<LessonDrillGate> {
  const rows = await tx.$queryRaw<
    Array<{ is_enabled: boolean; settings_json: unknown; passed: boolean }>
  >`
    select d.is_enabled, d.settings_json,
      exists (
        select 1 from lesson_drill_attempts a
        where a.drill_id = d.id and a.membership_id = ${args.membershipId}::uuid
          and a.passed_at is not null
      ) as passed
    from lesson_drills d
    where d.lesson_id = ${args.lessonId}::uuid
    limit 1
  `;
  const row = rows[0];
  return lessonDrillGateOf(
    row ? { isEnabled: row.is_enabled, settingsJson: row.settings_json, passed: row.passed } : null,
  );
}

export function drillLessonNeedsPass(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Pass the drill to complete this lesson.",
  });
}
