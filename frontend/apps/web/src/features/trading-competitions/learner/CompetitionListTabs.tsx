import Link from "next/link";

export type ListTab = "joined" | "open" | "finished" | "records";

export const LIST_TABS: Array<{ key: ListTab; label: string }> = [
  { key: "joined", label: "Your competitions" },
  { key: "open", label: "Open and upcoming" },
  { key: "finished", label: "Finished" },
  { key: "records", label: "Records" },
];

/** The list page's tabs. They are links, so each tab has its own address. */
export function CompetitionListTabs({
  current,
  counts,
}: {
  current: ListTab;
  counts: Partial<Record<ListTab, number>>;
}) {
  return (
    <nav
      aria-label="Competition lists"
      className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1"
    >
      {LIST_TABS.map((tab) => {
        const active = tab.key === current;
        const count = counts[tab.key];
        return (
          <Link
            key={tab.key}
            href={`/competitions?tab=${tab.key}`}
            prefetch={false}
            scroll={false}
            aria-current={active ? "page" : undefined}
            className={`-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            {count !== undefined ? (
              <span
                className={`rounded-full px-1.5 text-xs tabular-nums ${active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}
              >
                {count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
