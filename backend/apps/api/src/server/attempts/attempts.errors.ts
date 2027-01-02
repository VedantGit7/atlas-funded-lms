import { AtlasHttpError } from "@atlas/core/http/errors";

export function attemptNotFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Attempt not found.",
  });
}

export function attemptNotInProgress(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Attempt is not in progress.",
  });
}

export function attemptTimeExpired(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Attempt time limit has expired.",
  });
}

export function attemptLimitReached(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "Maximum attempts allowed for this assessment have been reached.",
  });
}

/** A short "3 hours 5 minutes" for the wait before a retake. */
export function describeWait(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const part = (count: number, unit: string) => `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
  if (hours === 0) return part(rest, "minute");
  return rest === 0 ? part(hours, "hour") : `${part(hours, "hour")} ${part(rest, "minute")}`;
}

export function attemptRetakeTooSoon(allowedAt: Date, now: Date = new Date()): AtlasHttpError {
  const seconds = Math.ceil((allowedAt.getTime() - now.getTime()) / 1000);
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: `You can try this again in ${describeWait(seconds)}. Use the time to review the lesson.`,
    retryAfterSeconds: Math.max(1, seconds),
  });
}

export function assessmentNotPublished(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Assessment not found.",
  });
}

export function invalidAttemptItem(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 400,
    message: "Item does not belong to this attempt.",
  });
}

/** 409: the key already started a different attempt (another learner or assessment). Audit M2. */
export function attemptKeyConflict(): AtlasHttpError {
  return new AtlasHttpError({
    code: "IDEMPOTENCY_CONFLICT",
    status: 409,
    message:
      "This Idempotency-Key was already used for a different request. Use a new key for a new operation.",
  });
}

/** A long answer over its word limit (S3.4b). */
export function answerOverWordLimit(limit: number, words: number): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 400,
    message: `Keep this answer to ${limit.toLocaleString("en")} words. It has ${words.toLocaleString("en")}.`,
  });
}

/** An upload answer without a confirmed file of this attempt (S3.4c). */
export function answerFileMissing(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 400,
    message: "The file wasn't found. Upload it again.",
  });
}

/** A file the upload question doesn't allow (S3.4c). */
export function answerFileInvalid(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}
