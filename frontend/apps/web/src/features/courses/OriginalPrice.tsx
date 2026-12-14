import type { ReactNode } from "react";

/**
 * A crossed-out price, shown before what the course costs now. Screen readers
 * often skip the line through it, so it is also said in words.
 */
export function OriginalPrice({ className, children }: { className: string; children: ReactNode }) {
  return (
    <s className={`line-through ${className}`}>
      <span className="sr-only">Original price </span>
      {children}
    </s>
  );
}
