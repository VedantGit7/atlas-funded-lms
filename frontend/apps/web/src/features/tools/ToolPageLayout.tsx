import type { ReactNode } from "react";
import Link from "next/link";

/** The heading every free tool page shares, with the way back to the tools. */
export function ToolPageLayout({
  title,
  description,
  backToTools = true,
  children,
}: {
  title: string;
  description: string;
  backToTools?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header>
        {backToTools ? (
          <Link
            href="/tools"
            className="mb-3 inline-block text-sm font-semibold text-primary no-underline hover:underline"
          >
            ← Trading tools
          </Link>
        ) : null}
        <h1 className="m-0 text-3xl font-extrabold tracking-tight text-foreground">{title}</h1>
        <p className="m-0 mt-2 max-w-2xl text-base text-muted-foreground">{description}</p>
      </header>
      {children}
    </div>
  );
}
