import { Clock } from "lucide-react";
import { articleHeadings, articleReadingMinutes } from "./article-markdown";

/**
 * Above an article lesson: how long it takes to read and, when it has a few
 * sections, links to each heading (the article renders with heading anchors).
 */
export function ArticleReadingAids({ body }: { body: string }) {
  const minutes = articleReadingMinutes(body);
  const headings = articleHeadings(body).filter((heading) => heading.level <= 3);

  return (
    <div className="space-y-4">
      <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <Clock className="h-4 w-4" aria-hidden="true" />
        {minutes} min read
      </p>
      {headings.length >= 2 ? (
        <nav
          aria-label="In this lesson"
          className="rounded-xl border border-border bg-card px-5 py-4"
        >
          <p className="text-sm font-semibold text-foreground">In this lesson</p>
          <ol className="mt-2 space-y-1.5 text-sm">
            {headings.map((heading) => (
              <li key={heading.id} className={heading.level === 3 ? "pl-4" : undefined}>
                <a
                  href={`#${heading.id}`}
                  className="text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
                >
                  {heading.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
    </div>
  );
}
