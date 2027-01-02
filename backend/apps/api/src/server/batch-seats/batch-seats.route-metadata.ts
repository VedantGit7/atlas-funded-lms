import type { RouteMetadata } from "@atlas/api/route-metadata";
import {
  createBatchMetadata,
  listBatchesMetadata,
} from "@atlas/domain/batches/batches.route-metadata";
import { batchesRepository } from "@atlas/domain/batches/batches.repository";
import {
  loadCourseForEnrollmentResourceRef,
  loadCourseResourceRef,
} from "../courses/load-course-resource-ref";
import { AtlasHttpError } from "@atlas/core/http/errors";

/**
 * Seats and waitlist (competitor plan #18, #19). Staff screens use the batch
 * permissions; a learner asking for a seat is checked like enrolling in the
 * batch's course, and the course's batches like reading the course.
 */

export const listSeatRequestsMetadata = listBatchesMetadata;
export const decideSeatRequestMetadata = createBatchMetadata;

export const listCourseBatchesMetadata = {
  permission: "course.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ tx, ctx, params }) => {
    const courseId = params["id"];
    if (!courseId) throw new Error("Missing course id");
    return await loadCourseResourceRef({ tx, ctx, courseId, requirePublished: true });
  },
} satisfies RouteMetadata;

export const requestSeatMetadata = {
  permission: "enrollment.create",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "authenticatedTenantWrite",
  idempotency: "none",
  resourceLoader: async ({ tx, ctx, params }) => {
    const batchId = params["id"];
    if (!batchId) throw new Error("Missing batch id");
    const batch = await batchesRepository.findBatchById(tx, batchId);
    if (!batch?.course_id) {
      throw new AtlasHttpError({
        code: "PERMISSION_DENIED",
        status: 404,
        message: "Batch not found.",
      });
    }
    return await loadCourseForEnrollmentResourceRef({ tx, ctx, courseId: batch.course_id });
  },
} satisfies RouteMetadata;
