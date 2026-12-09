import { z } from "zod";
import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import { findWorkflowDefinitionByKey } from "./course-authoring.repository";
import { courseWorkflowNotConfigured } from "./courses.errors";
import { updateWorkflowDefinition } from "../workflows/workflows.repository";

/**
 * Whether Publish puts a course live straight away or sends it to a reviewer
 * first (QA review 1 M27, owner decision D11: off by default). Kept on the
 * academy's "course.publish" workflow as `requireReview`; a workflow without
 * it publishes straight away.
 */
export const COURSE_PUBLISH_WORKFLOW_KEY = "course.publish";

export function reviewRequiredBeforePublishing(
  definitionJson: Record<string, unknown> | null | undefined,
): boolean {
  return definitionJson?.["requireReview"] === true;
}

export const coursePublishSettingsSchema = z.object({
  /** On: Publish sends the course to a reviewer. Off: Publish puts it live. */
  reviewBeforePublishing: z.boolean(),
});

export const coursePublishSettingsResponseSchema = z.object({
  data: coursePublishSettingsSchema,
});

export const updateCoursePublishSettingsBodySchema = coursePublishSettingsSchema.strict();

export type CoursePublishSettingsResponse = z.output<typeof coursePublishSettingsResponseSchema>;
export type UpdateCoursePublishSettingsBody = z.output<
  typeof updateCoursePublishSettingsBodySchema
>;

export async function getCoursePublishSettings(
  tx: TenantTx,
): Promise<CoursePublishSettingsResponse> {
  const workflow = await findWorkflowDefinitionByKey({ tx, key: COURSE_PUBLISH_WORKFLOW_KEY });
  return {
    data: {
      reviewBeforePublishing: reviewRequiredBeforePublishing(workflow?.definitionJson),
    },
  };
}

export async function updateCoursePublishSettings(
  tx: TenantTx,
  ctx: ServiceCtx,
  input: UpdateCoursePublishSettingsBody,
): Promise<CoursePublishSettingsResponse> {
  const workflow = await findWorkflowDefinitionByKey({ tx, key: COURSE_PUBLISH_WORKFLOW_KEY });
  if (!workflow) throw courseWorkflowNotConfigured();

  const before = reviewRequiredBeforePublishing(workflow.definitionJson);
  if (before !== input.reviewBeforePublishing) {
    await updateWorkflowDefinition({
      tx,
      id: workflow.id,
      definitionJson: { ...workflow.definitionJson, requireReview: input.reviewBeforePublishing },
    });
    await auditWriter.write(
      tx,
      {
        tenantId: ctx.tenantId,
        actorMembershipId: ctx.actorMembershipId,
        platformPrincipalId: null,
        requestId: ctx.requestId,
      },
      {
        action: "course.publish_settings.updated",
        target: { type: "workflow_definition", id: workflow.id },
        before: { reviewBeforePublishing: before },
        after: { reviewBeforePublishing: input.reviewBeforePublishing },
        reason: null,
        metadata: {},
      },
    );
  }

  return { data: { reviewBeforePublishing: input.reviewBeforePublishing } };
}
