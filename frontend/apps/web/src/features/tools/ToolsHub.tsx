import Link from "next/link";
import { Calculator, CalendarCheck, NotebookPen, type LucideIcon } from "lucide-react";

type Tool = {
  href: string;
  title: string;
  body: string;
  Icon: LucideIcon;
  /** Saves to the learner's account, so visitors sign up first. */
  needsAccount: boolean;
};

const TOOLS: readonly Tool[] = [
  {
    href: "/tools/risk-calculator",
    title: "Risk calculator",
    body: "Position size from your account, your risk per trade and your stop, and how many losses your daily limit allows.",
    Icon: Calculator,
    needsAccount: false,
  },
  {
    href: "/tools/journal",
    title: "Trade journal",
    body: "Write down every trade: the market, the result, the setup and whether you followed your plan. See your win rate as you go.",
    Icon: NotebookPen,
    needsAccount: true,
  },
  {
    href: "/tools/habits",
    title: "Habit tracker",
    body: "Tick the habits funded traders keep, day by day, and watch your streaks build.",
    Icon: CalendarCheck,
    needsAccount: true,
  },
];

/**
 * The free tools (QA review 1 D4). Visitors use the risk calculator straight
 * away; the journal and habit tracker save to a free account.
 */
export function ToolsHub({ signedIn }: { signedIn: boolean }) {
  return (
    <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-3">
      {TOOLS.map((tool) => {
        const visitorNeedsAccount = tool.needsAccount && !signedIn;
        const href = visitorNeedsAccount
          ? `/signup?${new URLSearchParams({ next: tool.href }).toString()}`
          : tool.href;
        return (
          <li
            key={tool.href}
            className="flex flex-col rounded-2xl border border-border bg-card p-6"
          >
            <tool.Icon className="h-7 w-7 text-primary" aria-hidden />
            <h2 className="m-0 mt-4 text-lg font-bold text-foreground">{tool.title}</h2>
            <p className="m-0 mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
              {tool.body}
            </p>
            <p className="m-0 mt-4 text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              {tool.needsAccount ? "Saves to your free account" : "No account needed"}
            </p>
            <Link
              href={href}
              className="mt-3 inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground no-underline hover:opacity-90"
            >
              {visitorNeedsAccount
                ? "Create a free account"
                : `Open the ${tool.title.toLowerCase()}`}
            </Link>
            {visitorNeedsAccount ? (
              <Link
                href={`/login?${new URLSearchParams({ next: tool.href }).toString()}`}
                className="mt-2 text-center text-sm font-semibold text-primary"
              >
                Sign in
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
