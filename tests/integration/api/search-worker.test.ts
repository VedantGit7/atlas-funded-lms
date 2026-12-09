import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { withTenantTx } from "@atlas/db";
import { processSearchSourceEvent } from "@atlas/domain/search/search.worker";
import { searchRepository } from "@atlas/domain/search/search.repository";
import { runSearchReindex } from "@atlas/domain/search/search-reindex-runner";
import "../../../backend/apps/api/src/server/search/search-source-adapters";
import { communityRepository } from "../../../backend/apps/api/src/server/community/community.repository";
import {
  authoringTenantTx,
  createCourseAuthoringFixture,
} from "../../fixtures/course-authoring-fixture";

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

describeWithDb("search worker", () => {
  it("indexes one derived entry from course.published", async () => {
    const fixture = await createCourseAuthoringFixture();

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
      await tx.$executeRaw`
        update courses
        set status = 'PUBLISHED', title = 'Worker Course Alpha', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;

      await processSearchSourceEvent(
        tx,
        {
          tenantId: fixture.tenantId,
          actorMembershipId: fixture.adminMembershipId,
          requestId: "req_worker_course",
        },
        {
          id: randomUUID(),
          eventType: "course.published",
          payload: { courseId: fixture.draftCourseId, publishedAt: new Date().toISOString() },
        },
      );
    });

    const entry = await withTenantTx(authoringTenantTx(fixture), async (tx) =>
      searchRepository.findIndexEntryByIdentity(tx, {
        sourceContext: "learning",
        sourceType: "course",
        sourceId: fixture.draftCourseId,
      }),
    );

    expect(entry?.title).toBe("Worker Course Alpha");
  });

  it("removes the course's entry on course.unpublished", async () => {
    const fixture = await createCourseAuthoringFixture();
    const ctx = {
      tenantId: fixture.tenantId,
      actorMembershipId: fixture.adminMembershipId,
      requestId: "req_worker_unpublish",
    };

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
      await tx.$executeRaw`
        update courses
        set status = 'PUBLISHED', title = 'Worker Course Unpublished', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;
      await processSearchSourceEvent(tx, ctx, {
        id: randomUUID(),
        eventType: "course.published",
        payload: { courseId: fixture.draftCourseId, publishedAt: new Date().toISOString() },
      });

      await tx.$executeRaw`
        update courses set status = 'DRAFT', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;
      await processSearchSourceEvent(tx, ctx, {
        id: randomUUID(),
        eventType: "course.unpublished",
        payload: { courseId: fixture.draftCourseId, unpublishedAt: new Date().toISOString() },
      });
    });

    const entry = await withTenantTx(authoringTenantTx(fixture), async (tx) =>
      searchRepository.findIndexEntryByIdentity(tx, {
        sourceContext: "learning",
        sourceType: "course",
        sourceId: fixture.draftCourseId,
      }),
    );

    expect(entry).toBeNull();
  });

  it("re-reads a live course on course.updated", async () => {
    const fixture = await createCourseAuthoringFixture();
    const ctx = {
      tenantId: fixture.tenantId,
      actorMembershipId: fixture.adminMembershipId,
      requestId: "req_worker_updated",
    };

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
      await tx.$executeRaw`
        update courses
        set status = 'PUBLISHED', title = 'Worker Course Before', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;
      await processSearchSourceEvent(tx, ctx, {
        id: randomUUID(),
        eventType: "course.published",
        payload: { courseId: fixture.draftCourseId, publishedAt: new Date().toISOString() },
      });

      // Settings changed on the live course (8 Dec batch).
      await tx.$executeRaw`
        update courses set title = 'Worker Course After', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;
      await processSearchSourceEvent(tx, ctx, {
        id: randomUUID(),
        eventType: "course.updated",
        payload: { courseId: fixture.draftCourseId, updatedAt: new Date().toISOString() },
      });
    });

    const entry = await withTenantTx(authoringTenantTx(fixture), async (tx) =>
      searchRepository.findIndexEntryByIdentity(tx, {
        sourceContext: "learning",
        sourceType: "course",
        sourceId: fixture.draftCourseId,
      }),
    );

    expect(entry?.title).toBe("Worker Course After");
  });

  it("replay keeps same index identity without duplicate rows", async () => {
    const fixture = await createCourseAuthoringFixture();

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
      await tx.$executeRaw`
        update courses
        set status = 'PUBLISHED', title = 'Replay Course', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;

      const event = {
        id: randomUUID(),
        eventType: "course.published",
        payload: { courseId: fixture.draftCourseId, publishedAt: new Date().toISOString() },
      };

      await processSearchSourceEvent(
        tx,
        {
          tenantId: fixture.tenantId,
          actorMembershipId: fixture.adminMembershipId,
          requestId: "req_worker_replay_1",
        },
        event,
      );

      await processSearchSourceEvent(
        tx,
        {
          tenantId: fixture.tenantId,
          actorMembershipId: fixture.adminMembershipId,
          requestId: "req_worker_replay_2",
        },
        event,
      );
    });

    const count = await withTenantTx(
      authoringTenantTx(fixture),
      async (tx) =>
        tx.$queryRaw<Array<{ count: number }>>`
        select count(*)::int as count
        from search_index_entries
        where tenant_id = ${fixture.tenantId}::uuid
          and source_context = 'learning'
          and source_type = 'course'
          and source_id = ${fixture.draftCourseId}::uuid
      `,
    );

    expect(count[0]?.count).toBe(1);
  });

  it("removes index entry when source becomes unavailable", async () => {
    const fixture = await createCourseAuthoringFixture();

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
      await tx.$executeRaw`
        update courses
        set status = 'PUBLISHED', title = 'Temporary Course', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;

      await processSearchSourceEvent(
        tx,
        {
          tenantId: fixture.tenantId,
          actorMembershipId: fixture.adminMembershipId,
          requestId: "req_worker_remove",
        },
        {
          id: randomUUID(),
          eventType: "course.published",
          payload: { courseId: fixture.draftCourseId, publishedAt: new Date().toISOString() },
        },
      );

      await tx.$executeRaw`
        update courses
        set status = 'DRAFT', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;

      await processSearchSourceEvent(
        tx,
        {
          tenantId: fixture.tenantId,
          actorMembershipId: fixture.adminMembershipId,
          requestId: "req_worker_remove_2",
        },
        {
          id: randomUUID(),
          eventType: "course.published",
          payload: { courseId: fixture.draftCourseId, publishedAt: new Date().toISOString() },
        },
      );
    });

    const entry = await withTenantTx(authoringTenantTx(fixture), async (tx) =>
      searchRepository.findIndexEntryByIdentity(tx, {
        sourceContext: "learning",
        sourceType: "course",
        sourceId: fixture.draftCourseId,
      }),
    );

    expect(entry).toBeNull();
  });

  it("ignores unknown events", async () => {
    const fixture = await createCourseAuthoringFixture();

    await expect(
      withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) =>
        processSearchSourceEvent(
          tx,
          {
            tenantId: fixture.tenantId,
            actorMembershipId: fixture.adminMembershipId,
            requestId: "req_worker_unknown",
          },
          {
            id: randomUUID(),
            eventType: "analytics.projection_requested",
            payload: {},
          },
        ),
      ),
    ).resolves.toBeUndefined();
  });

  it("reindex runs registered adapters only", async () => {
    const fixture = await createCourseAuthoringFixture();

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
      await tx.$executeRaw`
        update courses
        set status = 'PUBLISHED', title = 'Reindex Course', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;

      const result = await runSearchReindex(tx, {
        tenantId: fixture.tenantId,
        actorMembershipId: fixture.adminMembershipId,
        requestId: "req_worker_reindex",
      });

      expect(result.indexed).toBeGreaterThan(0);
    });
  });

  it("reindex removes entries whose source has left search (S0.5)", async () => {
    const fixture = await createCourseAuthoringFixture();
    const ctx = {
      tenantId: fixture.tenantId,
      actorMembershipId: fixture.adminMembershipId,
      requestId: "req_worker_reindex_stale",
    };

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) => {
      await tx.$executeRaw`
        update courses
        set status = 'PUBLISHED', title = 'Stale Course', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;
      await runSearchReindex(tx, ctx);

      // Unpublished without an event reaching the worker: only a reindex sees it.
      await tx.$executeRaw`
        update courses
        set status = 'DRAFT', updated_at = now()
        where id = ${fixture.draftCourseId}::uuid
      `;
      const result = await runSearchReindex(tx, ctx);
      expect(result.removed).toBeGreaterThanOrEqual(1);
    });

    const entry = await withTenantTx(authoringTenantTx(fixture), async (tx) =>
      searchRepository.findIndexEntryByIdentity(tx, {
        sourceContext: "learning",
        sourceType: "course",
        sourceId: fixture.draftCourseId,
      }),
    );
    expect(entry).toBeNull();
  });

  it("keeps lesson discussion threads out of search (S0.5)", async () => {
    const fixture = await createCourseAuthoringFixture();
    const ctx = {
      tenantId: fixture.tenantId,
      actorMembershipId: fixture.adminMembershipId,
      requestId: "req_worker_discussion",
    };
    const moduleId = randomUUID();
    const lessonId = randomUUID();

    const { discussionId, postId } = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) => {
        const space = await communityRepository.insertSpace(tx, {
          slug: `general-${randomUUID().slice(0, 8)}`,
          name: "General",
          visibility: "TENANT",
        });
        const body = {
          version: 1,
          blocks: [{ type: "paragraph", children: [{ type: "text", text: "Hello" }] }],
        };
        const post = await communityRepository.insertPost(tx, {
          spaceId: space.id,
          authorMembershipId: fixture.learnerMembershipId,
          title: "Weekly trading questions",
          bodyJson: body,
        });
        const discussion = await communityRepository.insertPost(tx, {
          spaceId: space.id,
          authorMembershipId: fixture.learnerMembershipId,
          title: "Discussion: Candles",
          bodyJson: body,
        });

        await tx.$executeRaw`
          insert into course_modules (id, tenant_id, course_id, title, position, status, created_at, updated_at)
          values (${moduleId}::uuid, ${fixture.tenantId}::uuid, ${fixture.draftCourseId}::uuid,
            'Module 1', 1, 'PUBLISHED', now(), now())
        `;
        await tx.$executeRaw`
          insert into lessons (id, tenant_id, module_id, slug, title, position, status, content_json, created_at, updated_at)
          values (${lessonId}::uuid, ${fixture.tenantId}::uuid, ${moduleId}::uuid, 'candles', 'Candles',
            1, 'PUBLISHED', ${JSON.stringify({ discussionPostId: discussion.id })}::jsonb, now(), now())
        `;

        // An entry left by an earlier reindex, before threads were excluded.
        await searchRepository.upsertIndexEntry(tx, {
          sourceContext: "community",
          sourceType: "post",
          sourceId: discussion.id,
          title: "Discussion: Candles",
          body: "Hello",
          visibility: "TENANT",
          accessJson: { spaceId: space.id },
        });

        await runSearchReindex(tx, ctx);

        // A post event for the thread doesn't bring it back either.
        await processSearchSourceEvent(tx, ctx, {
          id: randomUUID(),
          eventType: "community.post.created",
          payload: {
            postId: discussion.id,
            spaceId: space.id,
            authorMembershipId: fixture.learnerMembershipId,
            mentionMembershipIds: [],
          },
        });

        return { discussionId: discussion.id, postId: post.id };
      },
    );

    const [postEntry, discussionEntry] = await withTenantTx(
      authoringTenantTx(fixture),
      async (tx) => {
        const find = (sourceId: string) =>
          searchRepository.findIndexEntryByIdentity(tx, {
            sourceContext: "community",
            sourceType: "post",
            sourceId,
          });
        return [await find(postId), await find(discussionId)];
      },
    );
    expect(postEntry?.title).toBe("Weekly trading questions");
    expect(discussionEntry).toBeNull();
  });
});
