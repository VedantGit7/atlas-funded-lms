"use client";

import { useEffect, useState } from "react";
import { formatDateTime } from "../../../lib/format/academy-format";

const UNITS = [
  ["Days", 86_400],
  ["Hours", 3600],
  ["Min", 60],
  ["Sec", 1],
] as const;

function parts(seconds: number): Array<{ label: string; value: string }> {
  let rest = seconds;
  return UNITS.map(([label, size]) => {
    const value = Math.floor(rest / size);
    rest -= value * size;
    return { label, value: String(value).padStart(2, "0") };
  });
}

/**
 * A live countdown to a moment. The date is always written out for screen
 * readers and before the page is interactive; the ticking boxes are drawn
 * only in the browser, so the server and browser render the same page.
 */
export function Countdown({ to, label }: { to: string; label: string }) {
  const target = Date.parse(to);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const when = formatDateTime(to, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  const seconds = now === null ? null : Math.max(0, Math.floor((target - now) / 1000));
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label} <span className="font-normal normal-case tracking-normal">({when})</span>
      </p>
      {seconds === null ? null : seconds === 0 ? (
        <p className="m-0 text-sm font-semibold text-foreground">Any moment now</p>
      ) : (
        <div aria-hidden="true" className="flex gap-2">
          {parts(seconds).map((part) => (
            <span
              key={part.label}
              className="flex min-w-14 flex-col items-center rounded-xl border border-border bg-background px-2 py-1.5"
            >
              <span className="text-lg font-bold tabular-nums text-foreground">{part.value}</span>
              <span className="text-[11px] text-muted-foreground">{part.label}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
