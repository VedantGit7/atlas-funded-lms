import type { TenantTx } from "@atlas/db";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { createComment, listCommentsForPost } from "../community/community.service";
import { communityRepository } from "../community/community.repository";
import type { CreateCommentBody } from "../community/community.contract";
import {
  getEffectiveFeatures,
  mergeContentMetadata,
  parseContentMetadata,
} from "./lesson-content-metadata";
import {
  findLessonWithModuleAndCourse,
  isLessonLearnerVisible,
  updateLessonRecord,
} from "./lessons.repository";
import { lessonEnrollmentRequired, lessonNotFound } from "./lessons.errors";
import { findEnrollmentForMembership } from "../courses/courses.repository";

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
};

async function requireLearnerLesson(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  const lesson = await findLessonWithModuleAndCourse({ tx, lessonId });

  if (!lesson || lesson.tenantId !== ctx.tenantId) {
    throw lessonNotFound();
  }

  if (!isLessonLearnerVisible(lesson)) {
    throw lessonNotFound();
  }

  const enrollment = await findEnrollmentForMembership({
    tx,
    courseId: lesson.courseId,
    membershipId: ctx.actorMembershipId,
  });

  if (!enrollment) {
    throw lessonEnrollmentRequired();
  }

  return lesson;
}

async function resolveDiscussionSpaceId(tx: TenantTx): Promise<string> {
  const spaces = await communityRepository.listAllSpacesForManage(tx);
  const first = spaces[0];
  if (first) {
    return first.id;
  }

  // Unlisted: it only holds lessons' comment threads, which learners reach
  // from the lesson, so it never shows as an empty space (S1.13).
  const created = await communityRepository.insertSpace(tx, {
    slug: "lesson-discussions",
    name: "Lesson discussions",
    visibility: "UNLISTED",
  });

  return created.id;
}

/** The lesson's comment thread, if anyone has commented yet. */
async function existingDiscussionPostId(
  tx: TenantTx,
  ctx: ServiceCtx,
  lesson: { contentJson: Record<string, unknown> | null },
): Promise<string | null> {
  const metadata = parseContentMetadata(lesson.contentJson);
  if (!metadata.discussionPostId) return null;
  const post = await communityRepository.findPostById(tx, metadata.discussionPostId);
  return post && post.tenant_id === ctx.tenantId ? metadata.discussionPostId : null;
}

/**
 * The lesson's comment thread, made on the first comment. It used to be made
 * the first time anyone opened the lesson, as a "Discussion: Lesson X" post
 * by that learner, so the community filled with one per lesson (QA R2 H25).
 * The community never lists these threads (community.repository).
 */
async function ensureDiscussionPostId(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
): Promise<string> {
  const lesson = await requireLearnerLesson(tx, ctx, lessonId);
  const existing = await existingDiscussionPostId(tx, ctx, lesson);
  if (existing) return existing;

  const spaceId = await resolveDiscussionSpaceId(tx);
  const post = await communityRepository.insertPost(tx, {
    spaceId,
    authorMembershipId: ctx.actorMembershipId,
    title: `Discussion: ${lesson.title}`,
    bodyJson: {
      version: 1,
      blocks: [
        {
          type: "paragraph",
          children: [{ type: "text", text: `Lesson discussion for ${lesson.title}.` }],
        },
      ],
    },
  });

  const merged = mergeContentMetadata(lesson.contentJson, { discussionPostId: post.id });
  await updateLessonRecord({
    tx,
    lessonId,
    contentJson: merged,
  });

  return post.id;
}

export async function listLessonComments(tx: TenantTx, ctx: ServiceCtx, lessonId: string) {
  const lesson = await requireLearnerLesson(tx, ctx, lessonId);
  const features = getEffectiveFeatures(parseContentMetadata(lesson.contentJson));

  if (!features.allowComments) {
    throw new AtlasHttpError({
      code: "PERMISSION_DENIED",
      status: 403,
      message: "Comments are disabled for this lesson.",
    });
  }

  // Reading never creates the thread: no comments yet is an empty list.
  const postId = await existingDiscussionPostId(tx, ctx, lesson);
  if (!postId) return { data: { items: [] } };
  return listCommentsForPost(tx, ctx, postId);
}

export async function createLessonComment(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  input: CreateCommentBody,
) {
  const lesson = await requireLearnerLesson(tx, ctx, lessonId);
  const features = getEffectiveFeatures(parseContentMetadata(lesson.contentJson));

  if (!features.allowComments) {
    throw new AtlasHttpError({
      code: "PERMISSION_DENIED",
      status: 403,
      message: "Comments are disabled for this lesson.",
    });
  }

  const postId = await ensureDiscussionPostId(tx, ctx, lessonId);
  return createComment(tx, ctx, postId, input);
}
