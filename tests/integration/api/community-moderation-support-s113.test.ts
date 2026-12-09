import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import { assignSystemRoleToMembership } from "@atlas/access";
import {
  createPost,
  listPostsInSpace,
} from "../../../backend/apps/api/src/server/community/community.service";
import {
  createCourseModule,
  submitCourseForReview,
} from "../../../backend/apps/api/src/server/courses/course-authoring.service";
import {
  createLessonComment,
  listLessonComments,
} from "../../../backend/apps/api/src/server/lessons/lesson-discussion.service";
import { createLesson } from "../../../backend/apps/api/src/server/lessons/lessons.service";
import { createLessonBodySchema } from "../../../backend/apps/api/src/server/lessons/lesson-schemas";
import {
  createAppeal,
  createModerationCase,
  decideModerationCase,
  listModerationCases,
  reviewAppeal,
} from "../../../backend/apps/api/src/server/moderation/moderation.service";
import {
  getMySupportConversation,
  listMySupportConversations,
  notifyLearnerOfSupportReply,
  replyToMySupportConversation,
  startSupportConversation,
} from "../../../backend/apps/api/src/server/support/support.service";
import { sendMessage, listConversations } from "@atlas/domain/messenger/messenger.service";
import { actOnWorkflowTransition } from "../../../backend/apps/api/src/server/workflows/workflows.service";
import { adminCtx as authoringAdminCtx } from "../../fixtures/course-authoring-fixture";
import {
  authoringTenantTx,
  createCommunityFixture,
  learnerCtx,
  type CommunityFixture,
} from "../../fixtures/community-fixture";

/**
 * QA remediation S1.13 (review 2 H25, H26, H27):
 * - community: lesson threads stay out of the feed, a thread is created only
 *   when someone comments, and authors show by name;
 * - moderation: decide straight from a new report with distinct actions
 *   (hide, warn, dismiss), and an upheld appeal brings hidden content back;
 * - support: a learner writes in, staff reply from the Messenger inbox, and
 *   the learner is told.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const LEARNER_NAME = "Priya Shah";

function body(text: string) {
  return {
    version: 1 as const,
    blocks: [{ type: "paragraph" as const, children: [{ type: "text" as const, text }] }],
  };
}

function as<T>(fixture: CommunityFixture, membershipId: string, run: (tx: TenantTx) => Promise<T>) {
  return withTenantTx(authoringTenantTx(fixture, membershipId), run);
}

/** Give the learner a sign-up name and no profile name. */
async function nameLearner(fixture: CommunityFixture) {
  await as(fixture, fixture.adminMembershipId, async (tx) => {
    await tx.$executeRaw`
      update auth_principals set name = ${LEARNER_NAME}
      where id = (select auth_principal_id from memberships where id = ${fixture.learnerMembershipId}::uuid)
    `;
    await tx.$executeRaw`
      update member_profiles set display_name = null
      where membership_id = ${fixture.learnerMembershipId}::uuid
    `;
  });
}

async function seedModerator(fixture: CommunityFixture): Promise<string> {
  const membershipId = randomUUID();
  const principalId = randomUUID();
  await as(fixture, fixture.adminMembershipId, async (tx) => {
    const email = `moderator-${membershipId.slice(0, 8)}@example.test`;
    await tx.$executeRaw`
      insert into auth_principals (id, email, email_normalized, global_status, name, created_at, updated_at)
      values (${principalId}::uuid, ${email}, ${email}, 'active', 'Mod Team', now(), now())
    `;
    await tx.$executeRaw`
      insert into memberships (id, tenant_id, auth_principal_id, status, joined_at, created_at, updated_at)
      values (${membershipId}::uuid, ${fixture.tenantId}::uuid, ${principalId}::uuid, 'ACTIVE', now(), now(), now())
    `;
    await assignSystemRoleToMembership({
      tx,
      tenantId: fixture.tenantId,
      membershipId,
      roleKey: "moderator",
      assignedByMembershipId: fixture.adminMembershipId,
    });
  });
  return membershipId;
}

function ctxOf(fixture: CommunityFixture, membershipId: string) {
  const requestId = randomUUID();
  return {
    tenantId: fixture.tenantId,
    actorMembershipId: membershipId,
    requestId,
    idempotencyKey: `${requestId}-key`,
  };
}

async function learnerPost(fixture: CommunityFixture, title: string) {
  const learner = learnerCtx(fixture);
  const post = await as(fixture, fixture.learnerMembershipId, (tx) =>
    createPost(tx, { ...learner, idempotencyKey: randomUUID() }, fixture.tenantSpaceId, {
      title,
      bodyJson: body(`${title} body`),
    }),
  );
  return post.data.id;
}

async function reportPost(fixture: CommunityFixture, moderatorId: string, postId: string) {
  const opened = await as(fixture, moderatorId, (tx) =>
    createModerationCase(tx, ctxOf(fixture, moderatorId), {
      targetType: "post",
      targetId: postId,
      reasonKey: "spam",
    }),
  );
  expect(opened.data.status).toBe("OPEN");
  return opened.data.id;
}

async function inboxTitles(fixture: CommunityFixture, membershipId: string): Promise<string[]> {
  const rows = await as(
    fixture,
    fixture.adminMembershipId,
    (tx) => tx.$queryRaw<Array<{ title: string }>>`
      select payload_json->'inbox'->>'title' as title
      from notification_dispatches
      where membership_id = ${membershipId}::uuid and channel = 'in_app'
      order by created_at
    `,
  );
  return rows.map((row) => row.title);
}

async function postDeleted(fixture: CommunityFixture, postId: string): Promise<boolean> {
  const rows = await as(
    fixture,
    fixture.adminMembershipId,
    (tx) => tx.$queryRaw<Array<{ deleted: boolean }>>`
      select deleted_at is not null as deleted from posts where id = ${postId}::uuid
    `,
  );
  return rows[0]?.deleted ?? false;
}

describeWithDb("community, moderation and support (S1.13)", () => {
  it("moderators warn or dismiss straight from a new report, and the author is told by name", async () => {
    const fixture = await createCommunityFixture();
    await nameLearner(fixture);
    const moderatorId = await seedModerator(fixture);

    // Warn: no "begin review" first; the post stays up; the author gets a warning.
    const warnedPost = await learnerPost(fixture, "Signals for sale");
    const warnCase = await reportPost(fixture, moderatorId, warnedPost);
    const warned = await as(fixture, moderatorId, (tx) =>
      decideModerationCase(tx, ctxOf(fixture, moderatorId), warnCase, {
        decisionKey: "actioned",
        contentAction: "warn",
        reason: "No selling in the community.",
      }),
    );
    expect(warned.data.status).toBe("ACTIONED");
    expect(warned.data.target).toMatchObject({
      authorMembershipId: fixture.learnerMembershipId,
      authorName: LEARNER_NAME,
      deleted: false,
    });
    expect(await postDeleted(fixture, warnedPost)).toBe(false);
    expect(await inboxTitles(fixture, fixture.learnerMembershipId)).toContain(
      "A warning about your post",
    );

    // Dismiss: also straight from OPEN.
    const dismissedPost = await learnerPost(fixture, "Fine post");
    const dismissCase = await reportPost(fixture, moderatorId, dismissedPost);
    const dismissed = await as(fixture, moderatorId, (tx) =>
      decideModerationCase(tx, ctxOf(fixture, moderatorId), dismissCase, {
        decisionKey: "rejected",
      }),
    );
    expect(dismissed.data.status).toBe("REJECTED");
    expect(await postDeleted(fixture, dismissedPost)).toBe(false);
  });

  it("hides a post, and an upheld appeal brings it back and tells the author", async () => {
    const fixture = await createCommunityFixture();
    await nameLearner(fixture);
    const moderatorId = await seedModerator(fixture);
    const learner = learnerCtx(fixture);

    const postId = await learnerPost(fixture, "Heated thread");
    const caseId = await reportPost(fixture, moderatorId, postId);
    await as(fixture, moderatorId, (tx) =>
      decideModerationCase(tx, ctxOf(fixture, moderatorId), caseId, {
        decisionKey: "actioned",
        contentAction: "delete",
        reason: "Personal attack.",
      }),
    );
    expect(await postDeleted(fixture, postId)).toBe(true);
    const notices = await inboxTitles(fixture, fixture.learnerMembershipId);
    expect(notices).toContain("Your post was hidden");

    const appeal = await as(fixture, fixture.learnerMembershipId, (tx) =>
      createAppeal(
        tx,
        { ...learner, idempotencyKey: randomUUID() },
        {
          moderationCaseId: caseId,
          body: "It was a joke between friends.",
        },
      ),
    );
    const reviewed = await as(fixture, moderatorId, (tx) =>
      reviewAppeal(tx, ctxOf(fixture, moderatorId), appeal.data.id, {
        outcome: "uphold",
        nextCaseStatus: "REJECTED",
      }),
    );
    expect(reviewed.data.caseStatus).toBe("REJECTED");
    expect(await postDeleted(fixture, postId)).toBe(false);
    expect(await inboxTitles(fixture, fixture.learnerMembershipId)).toContain(
      "Your appeal was accepted",
    );

    // The case history says the content came back; search is told to re-index it.
    const listed = await as(fixture, moderatorId, (tx) =>
      listModerationCases(tx, ctxOf(fixture, moderatorId), {
        view: "cases",
        caseId,
        limit: 1,
      }),
    );
    const uphold = listed.data.items[0]?.decisions.find(
      (decision) => decision.decisionKey === "appeal_uphold",
    );
    expect(uphold?.metadata).toMatchObject({ restored: true });
    const restoreEvents = await as(
      fixture,
      fixture.adminMembershipId,
      (tx) => tx.$queryRaw<Array<{ count: number }>>`
        select count(*)::int as count from outbox_events
        where aggregate_id = ${caseId}
          and event_type = 'moderation.decided'
          and payload_json->>'contentAction' = 'restore'
      `,
    );
    expect(restoreEvents[0]?.count).toBe(1);
  });

  it("keeps lesson threads out of the feed and only creates one when someone comments", async () => {
    const fixture = await createCommunityFixture();
    await nameLearner(fixture);
    const instructor = {
      tenantId: fixture.tenantId,
      actorMembershipId: fixture.instructorMembershipId,
      requestId: randomUUID(),
    };

    // A live course with one lesson, the learner enrolled.
    const lessonId = await as(fixture, fixture.instructorMembershipId, async (tx) => {
      const section = await createCourseModule(tx, instructor, fixture.draftCourseId, {
        title: "Basics",
      });
      const lesson = await createLesson(
        tx,
        instructor,
        section.data.id,
        createLessonBodySchema.parse({ title: "Risk", slug: "risk", lessonType: "article" }),
      );
      return lesson.data.id;
    });
    const submitted = await as(fixture, fixture.instructorMembershipId, (tx) =>
      submitCourseForReview(tx, instructor, fixture.draftCourseId, {}),
    );
    await as(fixture, fixture.adminMembershipId, async (tx) => {
      await actOnWorkflowTransition(
        tx,
        authoringAdminCtx(fixture),
        submitted.data.workflowTransitionId,
        { action: "approve" },
      );
      await tx.$executeRaw`
        insert into enrollments (id, tenant_id, course_id, membership_id, status, enrolled_at)
        values (${randomUUID()}::uuid, ${fixture.tenantId}::uuid, ${fixture.draftCourseId}::uuid,
                ${fixture.learnerMembershipId}::uuid, 'active', now())
      `;
    });
    const learner = learnerCtx(fixture);
    const threadOf = () =>
      as(
        fixture,
        fixture.adminMembershipId,
        (tx) => tx.$queryRaw<Array<{ post_id: string | null }>>`
          select content_json->>'discussionPostId' as post_id from lessons where id = ${lessonId}::uuid
        `,
      ).then((rows) => rows[0]?.post_id ?? null);

    // Reading an empty discussion creates nothing.
    const empty = await as(fixture, fixture.learnerMembershipId, (tx) =>
      listLessonComments(tx, learner, lessonId),
    );
    expect(empty.data.items).toEqual([]);
    expect(await threadOf()).toBeNull();

    // The first comment creates the thread, and the comment carries the author's name.
    const comment = await as(fixture, fixture.learnerMembershipId, (tx) =>
      createLessonComment(tx, { ...learner, idempotencyKey: randomUUID() }, lessonId, {
        bodyJson: body("Is 1% risk per trade the rule?"),
      }),
    );
    expect(comment.data.author?.displayName).toBe(LEARNER_NAME);
    const threadId = await threadOf();
    expect(threadId).not.toBeNull();

    // Even if a lesson thread sat in a feed space, the feed leaves it out.
    const feedPost = await learnerPost(fixture, "Weekly wins");
    await as(fixture, fixture.adminMembershipId, async (tx) => {
      await tx.$executeRaw`
        update posts set space_id = ${fixture.tenantSpaceId}::uuid where id = ${threadId}::uuid
      `;
    });
    const feed = await as(fixture, fixture.learnerMembershipId, (tx) =>
      listPostsInSpace(tx, learner, fixture.tenantSpaceId),
    );
    const ids = feed.data.items.map((item) => item.id);
    expect(ids).toContain(feedPost);
    expect(ids).not.toContain(threadId);
    expect(feed.data.items.find((item) => item.id === feedPost)?.author?.displayName).toBe(
      LEARNER_NAME,
    );
  });

  it("lets a learner write to support, staff reply from the inbox, and the learner is told", async () => {
    const fixture = await createCommunityFixture();
    await nameLearner(fixture);
    const learner = learnerCtx(fixture);
    const staff = ctxOf(fixture, fixture.adminMembershipId);

    const started = await as(fixture, fixture.learnerMembershipId, (tx) =>
      startSupportConversation(tx, learner, {
        subject: "Video won't play",
        body: "Lesson 3 shows a black screen.",
      }),
    );
    const conversationId = started.data.id;
    expect(started.data.messages).toMatchObject([
      { body: "Lesson 3 shows a black screen.", fromYou: true, senderName: LEARNER_NAME },
    ]);

    // Staff see it in the Messenger inbox with the learner's name.
    const inbox = await as(fixture, fixture.adminMembershipId, (tx) =>
      listConversations(tx, staff, {}),
    );
    expect(inbox.data.items.find((item) => item.id === conversationId)?.learnerName).toBe(
      LEARNER_NAME,
    );

    // A staff reply, as the Messenger route sends it: the message, then the notice.
    await as(fixture, fixture.adminMembershipId, async (tx) => {
      const sent = await sendMessage(tx, staff, conversationId, { body: "Try another browser." });
      await notifyLearnerOfSupportReply(tx, staff, {
        conversationId,
        messageId: sent.data.id,
        senderMembershipId: sent.data.senderMembershipId,
      });
    });
    expect(await inboxTitles(fixture, fixture.learnerMembershipId)).toContain(
      "Support replied to your message",
    );

    const thread = await as(fixture, fixture.learnerMembershipId, (tx) =>
      getMySupportConversation(tx, learner, conversationId),
    );
    expect(thread.data.messages.map((message) => message.fromYou)).toEqual([true, false]);
    expect(thread.data.lastMessage?.fromStaff).toBe(true);

    await as(fixture, fixture.learnerMembershipId, (tx) =>
      replyToMySupportConversation(tx, learner, conversationId, { body: "That fixed it." }),
    );
    const list = await as(fixture, fixture.learnerMembershipId, (tx) =>
      listMySupportConversations(tx, learner),
    );
    expect(list.data.items).toHaveLength(1);
    expect(list.data.items[0]).toMatchObject({
      id: conversationId,
      messageCount: 3,
      lastMessage: { fromStaff: false, preview: "That fixed it." },
    });

    // Another member of the same academy can't open it.
    await expect(
      as(fixture, fixture.instructorMembershipId, (tx) =>
        getMySupportConversation(
          tx,
          ctxOf(fixture, fixture.instructorMembershipId),
          conversationId,
        ),
      ),
    ).rejects.toThrow(/Conversation not found/);
  });
});
