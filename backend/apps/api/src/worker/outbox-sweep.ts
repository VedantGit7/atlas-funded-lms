import { runExportFileCleanup } from "@atlas/domain/reports/export-file-cleanup";
import { randomUUID } from "node:crypto";
import { withGlobalDb } from "@atlas/db/global-db";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { purgeExpiredIdempotencyRecords } from "@atlas/api/idempotency-registry";
import { purgeExpiredProctoringMedia } from "../server/proctoring/proctoring-media-retention";
import { finalizeExpiredAttemptsForTenant } from "../server/attempts/attempt-deadline-sweep";
import { tickDueReportSchedulesForTenant } from "../server/reports/reports-tick.service";
import { expireDueCertificatesForTenant } from "../server/certificates/certificate-expiry.service";
import { queueDueMarketingEventReminders } from "../server/marketing-events/marketing-events.service";
import { queueDueLiveClassReminders } from "../server/lessons/live-class-reminders";
import { completeAttendedLiveClasses } from "../server/lessons/live-class-attendance";
import {
  createFxRateLoader,
  refreshFxRatesForTenantIfStale,
} from "@atlas/domain-config/services/fx.service";
import { purgeExpiredAttributionEvents } from "@atlas/domain/sales-marketing/attribution-retention";
import { getStorageProvider, parseStorageEnv } from "@atlas/storage";
import { purgeAbandonedUploads } from "@atlas/storage/abandoned-upload-purge";
import { runDueMemberErasures } from "@atlas/domain/data-rights/member-erasure.runner";
import { OUTBOX_PROCESSORS, type OutboxProcessor } from "./outbox-processors";
import { drainTenantUsageEvents, pruneTenantUsageEvents } from "@atlas/api/tenant-usage-meter";

export type SweepOptions = {
  /** Max events each processor drains per tenant per pass. */
  batchLimit: number;
  maxRetries: number;
  /** Completed bounded work keeps liveness independent of the tenant count. */
  onProgress?: (() => void) | undefined;
  /** Set when shutdown has been requested; the sweep stops at the next boundary. */
  signal?: AbortSignal | undefined;
  processors?: readonly OutboxProcessor[] | undefined;
  listTenantIds?: (() => Promise<string[]>) | undefined;
  listRetentionTenantIds?: (() => Promise<string[]>) | undefined;
  /**
   * Retention tasks, injectable for the same reason the processors are: a unit
   * test of sweep orchestration should not need a database and an object store
   * to assert that a failing processor is isolated from its neighbours.
   */
  retentionTasks?: readonly RetentionTask[] | undefined;
};

export type RetentionTask = {
  name: string;
  includeInactiveTenants?: boolean;
  /** Items one run handles at most, when it differs from the sweep's batch limit. */
  batchLimit?: number;
  run: (input: { tenantId: string; requestId: string }) => Promise<number>;
};

/**
 * Usage events drained per tenant per sweep. The API writes one per request, so
 * the outbox batch size (25) let a backlog build as soon as traffic passed
 * about 25 requests per sweep (staging load test, 7 Nov 2026).
 */
export const USAGE_DRAIN_BATCH_LIMIT = 500;

export type SweepResult = {
  requestId: string;
  tenants: number;
  processed: number;
  delivered: number;
  failed: number;
  skipped: number;
  /** Processor/tenant pairs that threw. The sweep continues past them. */
  errors: Array<{ processor: string; tenantId: string; message: string }>;
  /** True when at least one processor filled its batch — more work is waiting. */
  saturated: boolean;
  durationMs: number;
  abortedEarly: boolean;
  /** Expired idempotency records deleted this sweep (M10 retention). */
  idempotencyRecordsPurged: number;
  /** Expired proctoring media artifacts deleted this sweep (M12 retention). */
  proctoringMediaPurged: number;
  /** Expired attribution events deleted this sweep. */
  attributionEventsPurged: number;
  exportFilesPurged: number;
  usageEventsProcessed: number;
  /** Processed usage events past their two-day retry window, deleted this sweep. */
  usageEventsPruned: number;
  /** Timed attempts closed by their deadline this sweep (H1). */
  expiredAttemptsFinalized: number;
  /** Scheduled report runs enqueued this sweep (formerly a Vercel cron). */
  scheduledReportRunsEnqueued: number;
  /** Certificates past their expiry marked expired this sweep (formerly a cron, audit M5). */
  certificatesExpired: number;
  /** Tenants whose FX rates were refreshed this sweep (daily; formerly a cron, audit M5). */
  fxRatesRefreshed: number;
  /** Signed uploads never confirmed, removed a day later (launch plan 5.1). */
  abandonedUploadsPurged: number;
  /** Due deletion requests whose member was erased this sweep (launch plan 5.7). */
  membersErased: number;
  /** Event reminder emails queued this sweep (QA review 2 H29). */
  eventRemindersQueued: number;
  /** Live class reminders queued this sweep, one per class and reminder (S3.6). */
  liveClassRemindersQueued: number;
  /** Live class lessons completed because the learner joined and the class ended. */
  liveClassAttendanceCompleted: number;
};

export async function listAllRetentionTenantIds(): Promise<string[]> {
  const rows = await withGlobalDb(
    (db) => db.$queryRaw<{ id: string }[]>`SELECT id FROM tenants ORDER BY id`,
  );
  return rows.map((row) => row.id);
}

export async function listActiveTenantIds(): Promise<string[]> {
  const rows = await withGlobalDb(
    (db) => db.$queryRaw<{ id: string }[]>`
      SELECT id FROM tenants WHERE state = 'ACTIVE' AND deleted_at IS NULL ORDER BY id
    `,
  );
  return rows.map((row) => row.id);
}

/**
 * One pass over every active tenant x every outbox consumer group.
 *
 * Failure isolation is the whole point of the try/catch: a single tenant with a
 * poison event, or one consumer group whose downstream is down, must not stop
 * the other nine groups or the other tenants from draining. Per-event failures
 * are already dead-lettered inside `processOutboxBatch`; this catches the
 * batch-level failures above it (connection loss, tenant transaction rejected).
 */
/**
 * The production retention tasks. Separated from `runOutboxSweep` so the sweep's
 * orchestration can be tested without a database or an object store.
 */
/**
 * Which result counter each retention task reports into.
 *
 * A lookup rather than an if/else chain: the previous form sent anything that
 * was not the idempotency purge into the proctoring counter, so adding a third
 * task would have silently inflated a number about webcam footage with a count
 * of marketing events.
 */
const RETENTION_COUNTERS: Record<
  string,
  | "idempotencyRecordsPurged"
  | "proctoringMediaPurged"
  | "attributionEventsPurged"
  | "exportFilesPurged"
  | "usageEventsProcessed"
  | "usageEventsPruned"
  | "expiredAttemptsFinalized"
  | "scheduledReportRunsEnqueued"
  | "certificatesExpired"
  | "fxRatesRefreshed"
  | "abandonedUploadsPurged"
  | "membersErased"
  | "eventRemindersQueued"
  | "liveClassRemindersQueued"
  | "liveClassAttendanceCompleted"
> = {
  "usage-meter-drain": "usageEventsProcessed",
  "usage-events-prune": "usageEventsPruned",
  "export-file-purge": "exportFilesPurged",
  "idempotency-purge": "idempotencyRecordsPurged",
  "proctoring-media-purge": "proctoringMediaPurged",
  "attribution-events-purge": "attributionEventsPurged",
  "attempt-deadline-finalize": "expiredAttemptsFinalized",
  "report-schedule-tick": "scheduledReportRunsEnqueued",
  "certificate-expiry": "certificatesExpired",
  "fx-rate-refresh": "fxRatesRefreshed",
  "abandoned-upload-purge": "abandonedUploadsPurged",
  "member-erasure": "membersErased",
  "event-reminders": "eventRemindersQueued",
  "live-class-reminders": "liveClassRemindersQueued",
  "live-class-attendance": "liveClassAttendanceCompleted",
};

/** Tasks whose full batch means a backlog, so the worker should sweep again soon. */
const SATURATING_TASKS = new Set([
  "usage-meter-drain",
  "usage-events-prune",
  "attempt-deadline-finalize",
  "event-reminders",
  "live-class-reminders",
  "live-class-attendance",
]);

export function defaultRetentionTasks(batchLimit = 25): RetentionTask[] {
  // One live FX fetch per sweep at most, shared by every tenant that needs it.
  const loadFxRates = createFxRateLoader();
  return [
    {
      name: "usage-meter-drain",
      includeInactiveTenants: true,
      batchLimit: USAGE_DRAIN_BATCH_LIMIT,
      run: async ({ tenantId, requestId }) =>
        withTenantTx(
          { tenantId, requestId, allowAnonymousTenantRead: true },
          async (tx) =>
            (await drainTenantUsageEvents(tx, { limit: USAGE_DRAIN_BATCH_LIMIT })).processed,
        ),
    },
    {
      // Its own transaction: a failed prune must not roll back the drain above.
      name: "usage-events-prune",
      includeInactiveTenants: true,
      batchLimit: USAGE_DRAIN_BATCH_LIMIT,
      run: async ({ tenantId, requestId }) =>
        withTenantTx(
          { tenantId, requestId, allowAnonymousTenantRead: true },
          async (tx) =>
            (await pruneTenantUsageEvents(tx, { limit: USAGE_DRAIN_BATCH_LIMIT })).pruned,
        ),
    },
    {
      name: "export-file-purge",
      includeInactiveTenants: true,
      run: async (ctx) => {
        const result = await runExportFileCleanup(ctx);
        if (result.failed)
          throw new Error(
            `${result.failed} export deletion(s) unconfirmed; references retained for retry.`,
          );
        return result.deleted;
      },
    },
    {
      name: "idempotency-purge",
      run: async ({ tenantId, requestId }) =>
        withTenantTx({ tenantId, requestId, allowAnonymousTenantRead: true }, async (tx) =>
          purgeExpiredIdempotencyRecords(tx),
        ),
    },
    {
      name: "proctoring-media-purge",
      run: async ({ tenantId, requestId }) => {
        const storage = getStorageProvider();
        const bucket = parseStorageEnv(process.env).R2_BUCKET_NAME;
        const outcome = await withTenantTx(
          { tenantId, requestId, allowAnonymousTenantRead: true },
          async (tx) =>
            purgeExpiredProctoringMedia(tx, async (objectKey) => {
              await storage.deleteObject({ bucket, key: objectKey });
            }),
        );
        // Report partial failure after the transaction commits successful row
        // deletions. Failed objects keep their references for the next sweep.
        if (outcome.failed)
          throw new Error(
            `${outcome.failed} proctoring media deletion(s) failed; references retained for retry.`,
          );
        return outcome.deleted;
      },
    },
    {
      // H1: grade timed attempts the learner never submitted (closed tab, lost connection).
      // Not retention, but it needs the same per-active-tenant visit every sweep.
      name: "attempt-deadline-finalize",
      run: async ({ tenantId, requestId }) => {
        const outcome = await finalizeExpiredAttemptsForTenant({
          tenantId,
          requestId,
          limit: batchLimit,
        });
        if (outcome.failed)
          throw new Error(
            `${outcome.failed} expired attempt(s) could not be finalized; first: ${outcome.firstError ?? "unknown"}`,
          );
        return outcome.finalized;
      },
    },
    {
      // Scheduled reports. This was a Vercel cron every 15 minutes, which the Hobby plan
      // rejects; the worker checks each tenant once a minute and the `reports` processor
      // above already generates what it enqueues.
      name: "report-schedule-tick",
      run: async ({ tenantId, requestId }) =>
        tickDueReportSchedulesForTenant({ tenantId, requestId: `${requestId}:${tenantId}` }),
    },
    {
      // Event reminders the admin chose ("1 hour before"). They were saved and
      // never sent (QA review 2 H29); each sweep queues the ones now due.
      name: "event-reminders",
      run: async ({ tenantId, requestId }) =>
        withTenantTx({ tenantId, requestId, allowAnonymousTenantRead: true }, async (tx) =>
          queueDueMarketingEventReminders(
            tx,
            { tenantId, requestId: `${requestId}:${tenantId}` },
            batchLimit,
          ),
        ),
    },
    {
      // Live class lessons (S3.6): moves each class along by the clock and
      // queues the reminders the author chose ("1 hour before") once they're due.
      name: "live-class-reminders",
      run: async ({ tenantId, requestId }) =>
        withTenantTx({ tenantId, requestId, allowAnonymousTenantRead: true }, async (tx) =>
          queueDueLiveClassReminders(
            tx,
            { tenantId, requestId: `${requestId}:${tenantId}` },
            batchLimit,
          ),
        ),
    },
    {
      // A learner who joined a live class from its lesson completes it once
      // the class is over, even if they never open the lesson again.
      name: "live-class-attendance",
      run: async ({ tenantId, requestId }) =>
        withTenantTx({ tenantId, requestId, allowAnonymousTenantRead: true }, async (tx) =>
          completeAttendedLiveClasses(
            tx,
            { tenantId, requestId: `${requestId}:${tenantId}` },
            batchLimit,
          ),
        ),
    },
    {
      // Audit M5: was a daily cron that expired every tenant's certificates in
      // one HTTP request. Per tenant here, each failure isolated, and expiry is
      // now within a minute of the due time instead of up to a day late.
      name: "certificate-expiry",
      run: async ({ tenantId, requestId }) =>
        expireDueCertificatesForTenant({ tenantId, requestId: `${requestId}:${tenantId}` }),
    },
    {
      // Audit M5: was a daily cron over every tenant in one request. A no-op
      // for a tenant already refreshed today (UTC).
      name: "fx-rate-refresh",
      run: async ({ tenantId, requestId }) =>
        refreshFxRatesForTenantIfStale({
          tenantId,
          requestId: `${requestId}:${tenantId}`,
          loadRates: loadFxRates,
        }),
    },
    {
      // Signed uploads never confirmed: the object, if any bytes arrived, then
      // the pending reference (launch plan 5.1). Inactive tenants too, since
      // their storage costs the same.
      name: "abandoned-upload-purge",
      includeInactiveTenants: true,
      run: async ({ tenantId, requestId }) => {
        const storage = getStorageProvider();
        const outcome = await withTenantTx(
          { tenantId, requestId, allowAnonymousTenantRead: true },
          async (tx) =>
            purgeAbandonedUploads(tx, ({ bucket, key }) => storage.deleteObject({ bucket, key })),
        );
        if (outcome.failed)
          throw new Error(
            `${outcome.failed} abandoned upload deletion(s) failed; references retained for retry.`,
          );
        return outcome.deleted;
      },
    },
    {
      // Launch plan 5.7: deletion requests whose 7 days have passed, or that an
      // admin processed, are erased (docs/engineering/member-erasure.md).
      // Every academy, active or not: the Privacy Policy's promise doesn't lapse.
      name: "member-erasure",
      includeInactiveTenants: true,
      run: async ({ tenantId, requestId }) => {
        const storage = getStorageProvider();
        const defaultBucket = parseStorageEnv(process.env).R2_BUCKET_NAME;
        return runDueMemberErasures(
          { tenantId, requestId },
          {
            deleteObject: ({ bucket, key }) =>
              storage.deleteObject({ bucket: bucket ?? defaultBucket, key }),
          },
        );
      },
    },
    {
      // A no-op for every tenant that has not opted in, which is the default.
      // This task visits active tenants only; deletion follows their setting.
      name: "attribution-events-purge",
      run: async ({ tenantId, requestId }) =>
        withTenantTx({ tenantId, requestId, allowAnonymousTenantRead: true }, async (tx) =>
          purgeExpiredAttributionEvents(tx),
        ),
    },
  ];
}

export async function runOutboxSweep(options: SweepOptions): Promise<SweepResult> {
  if (
    !Number.isSafeInteger(options.batchLimit) ||
    options.batchLimit < 1 ||
    options.batchLimit > 100
  )
    throw new Error("OUTBOX_WORKER_BATCH_LIMIT must be an integer between 1 and 100");
  const startedAt = Date.now();
  const requestId = randomUUID();
  const processors = options.processors ?? OUTBOX_PROCESSORS;
  const listTenants = options.listTenantIds ?? listActiveTenantIds;

  const result: SweepResult = {
    requestId,
    tenants: 0,
    processed: 0,
    delivered: 0,
    failed: 0,
    skipped: 0,
    errors: [],
    saturated: false,
    durationMs: 0,
    abortedEarly: false,
    idempotencyRecordsPurged: 0,
    proctoringMediaPurged: 0,
    attributionEventsPurged: 0,
    exportFilesPurged: 0,
    usageEventsProcessed: 0,
    usageEventsPruned: 0,
    expiredAttemptsFinalized: 0,
    scheduledReportRunsEnqueued: 0,
    certificatesExpired: 0,
    fxRatesRefreshed: 0,
    abandonedUploadsPurged: 0,
    membersErased: 0,
    eventRemindersQueued: 0,
    liveClassRemindersQueued: 0,
    liveClassAttendanceCompleted: 0,
  };

  const tenantIds = await listTenants();
  result.tenants = tenantIds.length;

  for (const tenantId of tenantIds) {
    if (options.signal?.aborted) {
      result.abortedEarly = true;
      break;
    }

    for (const processor of processors) {
      if (options.signal?.aborted) {
        result.abortedEarly = true;
        break;
      }

      try {
        const limit = Math.min(options.batchLimit, processor.maxBatchLimit ?? options.batchLimit);
        const batch = await processor.run({
          tenantId,
          requestId: `${requestId}:${processor.name}:${tenantId}`,
          limit,
          maxRetries: options.maxRetries,
        });

        result.processed += batch.processed;
        result.delivered += batch.delivered;
        result.failed += batch.failed;
        result.skipped += batch.skipped;

        if (batch.processed >= limit) result.saturated = true;
        options.onProgress?.();
      } catch (error) {
        result.errors.push({
          processor: processor.name,
          tenantId,
          message: error instanceof Error ? error.message.slice(0, 500) : String(error),
        });
      }
    }
  }

  // Retention. Both tasks visit every tenant, so they ride the sweep that is
  // already doing exactly that rather than adding scheduled jobs of their own.
  //
  //   M10 — idempotency records hold request fingerprints and response bodies,
  //         so keeping them past expiry is a privacy cost as well as a growing
  //         table.
  //   M12 — proctoring media is webcam and screen footage of learners sitting
  //         exams. The table had an expiry column and nothing that ever acted on
  //         it, and a retention policy with no deletion job is indistinguishable
  //         from no policy.
  const retentionTasks = options.retentionTasks ?? defaultRetentionTasks(options.batchLimit);

  const retentionTenantIds = retentionTasks.some((task) => task.includeInactiveTenants)
    ? await (options.listRetentionTenantIds ?? listAllRetentionTenantIds)()
    : tenantIds;
  const activeTenants = new Set(tenantIds);
  for (const tenantId of retentionTenantIds) {
    if (options.signal?.aborted) {
      result.abortedEarly = true;
      break;
    }

    for (const task of retentionTasks) {
      if (options.signal?.aborted) {
        result.abortedEarly = true;
        break;
      }
      if (!task.includeInactiveTenants && !activeTenants.has(tenantId)) continue;
      try {
        const purged = await task.run({
          tenantId,
          requestId: `${requestId}:${task.name}`,
        });
        const counter = RETENTION_COUNTERS[task.name];
        if (counter) result[counter] += purged;
        if (SATURATING_TASKS.has(task.name) && purged >= (task.batchLimit ?? options.batchLimit))
          result.saturated = true;
        options.onProgress?.();
      } catch (error) {
        result.errors.push({
          processor: task.name,
          tenantId,
          message: error instanceof Error ? error.message.slice(0, 500) : String(error),
        });
      }
    }
  }

  result.durationMs = Date.now() - startedAt;
  return result;
}
