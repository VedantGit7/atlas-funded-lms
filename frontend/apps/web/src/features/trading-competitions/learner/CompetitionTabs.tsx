import Link from "next/link";
import { ArrowLeft } from "lucide-react";

type Tab = "overview" | "trade" | "leaderboard" | "report";

/** Moves between one competition's pages. Only the pages open to this learner show. */
export function CompetitionTabs({
  competitionId,
  title,
  current,
  joined,
  showReport,
}: {
  competitionId: string;
  title: string;
  current: Tab;
  joined: boolean;
  showReport: boolean;
}) {
  const tabs: Array<{ key: Tab; label: string; href: string }> = [
    { key: "overview", label: "Overview", href: `/competitions/${competitionId}` },
  ];
  if (joined)
    tabs.push({
      key: "trade",
      label: "Trading room",
      href: `/competitions/${competitionId}/trade`,
    });
  tabs.push({
    key: "leaderboard",
    label: "Leaderboard",
    href: `/competitions/${competitionId}/leaderboard`,
  });
  if (joined && showReport) {
    tabs.push({ key: "report", label: "My report", href: `/competitions/${competitionId}/report` });
  }
  return (
    <div className="flex flex-col gap-3">
      <Link
        href="/competitions"
        prefetch={false}
        className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All competitions
      </Link>
      <h1 className="m-0 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{title}</h1>
      <nav aria-label="Competition pages" className="-mx-1 flex gap-1 overflow-x-auto px-1">
        {tabs.map((tab) => {
          const active = tab.key === current;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                active
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
