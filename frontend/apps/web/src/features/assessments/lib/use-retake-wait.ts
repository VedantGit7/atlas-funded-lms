"use client";

import { useEffect, useState } from "react";

/** "2 hours 14 minutes", rounded up to the minute. */
export function describeRetakeWait(milliseconds: number): string {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const part = (count: number, unit: string) => `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
  if (hours === 0) return part(rest, "minute");
  return rest === 0 ? part(hours, "hour") : `${part(hours, "hour")} ${part(rest, "minute")}`;
}

/**
 * The wait before the learner's next attempt, counting down: null once they
 * may start (or when the quiz asks for no wait). Checks every 30 seconds, so
 * the Start button comes back without a reload.
 */
export function useRetakeWait(nextAttemptAt: string | null | undefined): string | null {
  const until = nextAttemptAt ? Date.parse(nextAttemptAt) : Number.NaN;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!Number.isFinite(until) || until <= Date.now()) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= until) window.clearInterval(timer);
    }, 30_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [until]);

  if (!Number.isFinite(until) || until <= now) return null;
  return describeRetakeWait(until - now);
}
