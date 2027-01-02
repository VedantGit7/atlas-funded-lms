import { z } from "zod";

/**
 * Seats in a batch and its waitlist (competitor plan #18), and entry by
 * application (plan #19): a learner or an application form asks for a seat,
 * staff approve or decline, and the learner is told either way.
 */

export const seatRequestStatusSchema = z.enum(["PENDING", "APPROVED", "DECLINED", "WITHDRAWN"]);
export const seatRequestSourceSchema = z.enum(["learner", "application", "staff"]);

export const seatRequestDtoSchema = z.object({
  id: z.uuid(),
  batchId: z.uuid(),
  status: seatRequestStatusSchema,
  source: seatRequestSourceSchema,
  membershipId: z.uuid().nullable(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  message: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
});

export const batchSeatRequestsQuerySchema = z
  .object({ status: z.enum(["PENDING", "DECIDED", "ALL"]).default("PENDING") })
  .strict();

export const batchSeatRequestsResponseSchema = z.object({
  data: z.object({ items: z.array(seatRequestDtoSchema) }),
});

export const decideSeatRequestBodySchema = z
  .object({
    decision: z.enum(["approve", "decline"]),
    /** Sent to the learner with the decision. */
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const seatRequestResponseSchema = z.object({ data: seatRequestDtoSchema });

/** A batch of a course as a learner or visitor sees it. */
export const courseBatchSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  seatLimit: z.number().int().nullable(),
  /** Null when the batch has no seat limit. */
  seatsLeft: z.number().int().nonnegative().nullable(),
  /** The signed-in learner's place: in it, asked (and their place in the queue), or nothing yet. */
  mine: z
    .object({
      status: z.enum(["MEMBER", "PENDING", "DECLINED"]),
      queuePosition: z.number().int().positive().nullable(),
    })
    .nullable(),
});

export const courseBatchesResponseSchema = z.object({
  data: z.object({ items: z.array(courseBatchSchema) }),
});

export const requestSeatBodySchema = z
  .object({ message: z.string().trim().max(1000).optional() })
  .strict();

export const courseBatchParamsSchema = z.object({ id: z.uuid() }).strict();

export type SeatRequestDto = z.infer<typeof seatRequestDtoSchema>;
export type CourseBatch = z.infer<typeof courseBatchSchema>;
export type CourseBatchesResponse = z.infer<typeof courseBatchesResponseSchema>;
export type BatchSeatRequestsResponse = z.infer<typeof batchSeatRequestsResponseSchema>;
export type SeatRequestResponse = z.infer<typeof seatRequestResponseSchema>;
