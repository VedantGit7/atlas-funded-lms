import type { TenantTx } from "@atlas/db";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import { batchesRepository } from "@atlas/domain/batches/batches.repository";
import { takeBatchSeat } from "@atlas/domain/batches/batches.service";
import { enrollMemberInCourseByInstructor } from "../enrollments/enrollments.service";
import { notifyLearners } from "../notifications/learner-notifications";
import { queueBatchSeatEmail } from "./batch-seat-email";
import {
  batchSeatRequestsQuerySchema,
  batchSeatRequestsResponseSchema,
  courseBatchesResponseSchema,
  decideSeatRequestBodySchema,
  requestSeatBodySchema,
  seatRequestResponseSchema,
  type SeatRequestDto,
} from "./batch-seats.schemas";
import { batchSeatsRepository, type SeatRequestRow } from "./batch-seats.repository";

/**
 * Seats in a batch and its waitlist (competitor plan #18), and entry by
 * application (plan #19). A learner asks for a seat from the course page, or
 * an application form linked to the batch asks for them; staff approve (the
 * learner joins the batch and its course) or decline, and the learner is told
 * either way. While the batch is full, requests wait in order: the waitlist.
 */

function notFound(message = "Batch not found."): AtlasHttpError {
  return new AtlasHttpError({ code: "PERMISSION_DENIED", status: 404, message });
}

function conflict(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 409, message });
}

function toDto(row: SeatRequestRow): SeatRequestDto {
  return {
    id: row.id,
    batchId: row.batch_id,
    status: row.status as SeatRequestDto["status"],
    source: row.source as SeatRequestDto["source"],
    membershipId: row.membership_id,
    name: row.member_name ?? row.contact_name,
    email: row.member_email ?? row.contact_email,
    message: row.message,
    decisionNote: row.decision_note,
    createdAt: row.created_at.toISOString(),
    decidedAt: row.decided_at?.toISOString() ?? null,
  };
}

/** The open batches of a course, with seats left and where the learner stands. */
export async function listCourseBatches(
  tx: TenantTx,
  ctx: { actorMembershipId: string | null },
  courseId: string,
) {
  const rows = await batchSeatsRepository.listOpenCourseBatches(tx, courseId);
  const standing = ctx.actorMembershipId
    ? await batchSeatsRepository.learnerStandingInBatches(
        tx,
        rows.map((row) => row.id),
        ctx.actorMembershipId,
      )
    : [];
  const standingById = new Map(standing.map((row) => [row.batch_id, row]));
  return courseBatchesResponseSchema.parse({
    data: {
      items: rows.map((row) => {
        const mine = standingById.get(row.id);
        const taken = Number(row.member_count);
        return {
          id: row.id,
          name: row.name,
          startsAt: row.starts_at?.toISOString() ?? null,
          endsAt: row.ends_at?.toISOString() ?? null,
          seatLimit: row.seat_limit,
          seatsLeft: row.seat_limit == null ? null : Math.max(row.seat_limit - taken, 0),
          mine: mine?.member
            ? { status: "MEMBER", queuePosition: null }
            : mine?.status === "PENDING"
              ? { status: "PENDING", queuePosition: Number(mine.queue_position ?? 1) }
              : mine?.status === "DECLINED"
                ? { status: "DECLINED", queuePosition: null }
                : null,
        };
      }),
    },
  });
}

async function requireOpenBatch(tx: TenantTx, batchId: string) {
  const batch = await batchesRepository.findBatchById(tx, batchId);
  if (!batch || batch.status !== "ACTIVE" || !batch.course_id) throw notFound();
  if (batch.ends_at && batch.ends_at <= new Date()) throw conflict("This batch has ended.");
  return batch;
}

/** The signed-in learner asks for a seat. Asking again returns the open request. */
export async function requestBatchSeat(
  tx: TenantTx,
  ctx: ServiceCtx,
  batchId: string,
  rawBody: unknown,
) {
  const body = requestSeatBodySchema.parse(rawBody ?? {});
  await requireOpenBatch(tx, batchId);
  if (await batchesRepository.isMember(tx, { batchId, membershipId: ctx.actorMembershipId })) {
    throw conflict("You already have a seat in this batch.");
  }
  const open = await batchSeatsRepository.findOpenForMember(tx, batchId, ctx.actorMembershipId);
  const id =
    open?.id ??
    (await batchSeatsRepository.insert(tx, {
      batchId,
      membershipId: ctx.actorMembershipId,
      email: null,
      name: null,
      source: "learner",
      submissionId: null,
      message: body.message?.trim() || null,
    }));
  const row = await batchSeatsRepository.findById(tx, id);
  if (!row) throw notFound();
  return seatRequestResponseSchema.parse({ data: toDto(row) });
}

/** The learner takes back their open request. */
export async function withdrawBatchSeat(tx: TenantTx, ctx: ServiceCtx, batchId: string) {
  const open = await batchSeatsRepository.findOpenForMember(tx, batchId, ctx.actorMembershipId);
  if (!open) throw notFound("You have no open request for this batch.");
  await batchSeatsRepository.decide(tx, {
    id: open.id,
    status: "WITHDRAWN",
    note: null,
    deciderMembershipId: ctx.actorMembershipId,
  });
  const row = await batchSeatsRepository.findById(tx, open.id);
  if (!row) throw notFound();
  return seatRequestResponseSchema.parse({ data: toDto(row) });
}

/**
 * An application form linked to a batch (plan #19): the entry becomes a seat
 * request, tied to the person's account when they have one.
 */
export async function requestSeatFromApplication(
  tx: TenantTx,
  args: {
    batchId: string;
    email: string;
    name: string | null;
    membershipId: string | null;
    submissionId: string;
  },
): Promise<string | null> {
  const batch = await batchesRepository.findBatchById(tx, args.batchId);
  if (!batch || batch.status !== "ACTIVE") return null;
  if (args.membershipId) {
    if (
      await batchesRepository.isMember(tx, {
        batchId: args.batchId,
        membershipId: args.membershipId,
      })
    ) {
      return null;
    }
    const open = await batchSeatsRepository.findOpenForMember(tx, args.batchId, args.membershipId);
    if (open) return open.id;
  } else {
    const open = await batchSeatsRepository.findOpenForEmail(tx, args.batchId, args.email);
    if (open) return open.id;
  }
  return batchSeatsRepository.insert(tx, {
    batchId: args.batchId,
    membershipId: args.membershipId,
    email: args.email,
    name: args.name,
    source: "application",
    submissionId: args.submissionId,
    message: null,
  });
}

export async function listBatchSeatRequests(
  tx: TenantTx,
  _ctx: ServiceCtx,
  batchId: string,
  rawQuery: unknown,
) {
  const query = batchSeatRequestsQuerySchema.parse(rawQuery ?? {});
  const batch = await batchesRepository.findBatchById(tx, batchId);
  if (!batch) throw notFound();
  const rows = await batchSeatsRepository.listForBatch(tx, batchId, query.status);
  return batchSeatRequestsResponseSchema.parse({ data: { items: rows.map(toDto) } });
}

function formatDay(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** What the learner is told about the decision. */
export function seatDecisionMessage(args: {
  approved: boolean;
  batchName: string;
  startsOn: string | null;
  note: string | null;
}): { outcome: string; message: string } {
  const note = args.note ? ` ${args.note}` : "";
  if (args.approved) {
    const start = args.startsOn ? ` It starts on ${args.startsOn}.` : "";
    return {
      outcome: "You have a seat",
      message: `Your seat in ${args.batchName} is confirmed.${start}${note}`,
    };
  }
  return {
    outcome: "No seat this time",
    message: `We couldn't offer you a seat in ${args.batchName}.${note || " You're welcome to ask for a later batch."}`,
  };
}

/** Staff approve (the learner joins the batch and its course) or decline. */
export async function decideBatchSeatRequest(
  tx: TenantTx,
  ctx: ServiceCtx,
  requestId: string,
  rawBody: unknown,
) {
  const body = decideSeatRequestBodySchema.parse(rawBody);
  const request = await batchSeatsRepository.findById(tx, requestId);
  if (!request) throw notFound("Seat request not found.");
  if (request.status !== "PENDING") throw conflict("This request has already been decided.");
  const batch = await batchesRepository.findBatchById(tx, request.batch_id);
  if (!batch) throw notFound();

  const approved = body.decision === "approve";
  let membershipId = request.membership_id;
  if (!membershipId && request.contact_email) {
    membershipId = await batchSeatsRepository.findMembershipIdByEmail(tx, request.contact_email);
  }
  if (approved) {
    if (!membershipId) {
      throw conflict(
        `${request.contact_email ?? "This person"} has no account yet. Ask them to sign up with that email, then approve.`,
      );
    }
    await takeBatchSeat(tx, { batchId: batch.id, membershipId });
    if (batch.course_id) {
      await enrollMemberInCourseByInstructor(tx, ctx, batch.course_id, { membershipId });
    }
  }

  const note = body.note?.trim() || null;
  await batchSeatsRepository.decide(tx, {
    id: request.id,
    status: approved ? "APPROVED" : "DECLINED",
    note,
    deciderMembershipId: ctx.actorMembershipId,
    membershipId,
  });

  const words = seatDecisionMessage({
    approved,
    batchName: batch.name,
    startsOn: formatDay(batch.starts_at),
    note,
  });
  if (!membershipId && request.contact_email) {
    // An applicant with no account has no notices: tell them by email.
    await queueBatchSeatEmail(tx, ctx, {
      seatRequestId: request.id,
      email: request.contact_email,
      name: request.contact_name,
      outcome: words.outcome,
      message: words.message,
    });
  }
  if (membershipId) {
    await notifyLearners(tx, ctx, {
      key: "learning.batch_seat",
      occurrence: request.id,
      membershipIds: [membershipId],
      variables: { batchName: batch.name, outcome: words.outcome, message: words.message },
      actionPath: batch.course_id ? `/courses/${batch.course_id}` : "/courses",
    });
  }

  const row = await batchSeatsRepository.findById(tx, request.id);
  if (!row) throw notFound("Seat request not found.");
  return seatRequestResponseSchema.parse({ data: toDto(row) });
}
