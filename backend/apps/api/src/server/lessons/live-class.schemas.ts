import { z } from "zod";
import {
  LIVE_CLASS_LIMITS,
  LIVE_CLASS_REMINDERS,
  LIVE_CLASS_REMINDER_KEYS,
  type LiveClassInput,
} from "./live-class.contract";

/**
 * The body of `PUT /api/v1/lessons/:id/live` (S3.6). Only the shape is
 * checked here; `liveClassProblem` (live-class.contract.ts) gives the author
 * a sentence for anything wrong with the values.
 */
export const liveClassInputSchema = z
  .object({
    date: z.string().max(10),
    time: z.string().max(5),
    timeZone: z.string().max(64),
    durationMinutes: z.number().int(),
    meetingUrl: z.string().max(LIVE_CLASS_LIMITS.maxTextLength).nullable(),
    recordingUrl: z.string().max(LIVE_CLASS_LIMITS.maxTextLength).nullable(),
    instructions: z.string().max(LIVE_CLASS_LIMITS.maxTextLength).nullable(),
    reminders: z.array(z.enum(LIVE_CLASS_REMINDER_KEYS)).max(LIVE_CLASS_REMINDERS.length),
  })
  .strict() satisfies z.ZodType<LiveClassInput>;
