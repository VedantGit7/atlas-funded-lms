import Link from "next/link";
import type { PublicGlossaryTermResponse } from "@atlas/contracts/glossary/glossary.schemas";
import { ArticleMarkdown } from "../lessons/article-markdown";
import { SaveTermButton } from "../bookmarks/SaveTermButton";

type Term = PublicGlossaryTermResponse["data"];

const linkClass =
  "text-[var(--fba-ind-tx)] no-underline hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)]";

/** One glossary term's page: its meaning, the longer explanation, related terms. */
export function PublicGlossaryTerm({ term }: { term: Term }) {
  return (
    <div className="px-7 pb-24 pt-10 max-[768px]:px-4">
      <div className="mx-auto max-w-[760px]">
        <Link href="/glossary" className={`${linkClass} text-[14px] font-semibold`}>
          ← Glossary
        </Link>

        <article className="mt-8">
          {term.category ? (
            <p className="m-0 mb-2 text-[13px] font-semibold text-[var(--fba-ind-tx)]">
              {term.category}
            </p>
          ) : null}
          <div className="flex items-start justify-between gap-4">
            <h1 className="m-0 text-[38px] font-extrabold leading-[1.12] text-balance text-[var(--fba-tx)] max-[768px]:text-[28px]">
              {term.term}
            </h1>
            <div className="pt-2">
              <SaveTermButton slug={term.slug} />
            </div>
          </div>
          {term.aliases.length > 0 ? (
            <p className="m-0 mt-2 text-[14px] text-[var(--fba-tx3)]">
              Also called {term.aliases.join(", ")}
            </p>
          ) : null}
          <p className="m-0 mt-6 text-[19px] leading-[1.6] text-[var(--fba-tx)]">
            {term.shortDefinition}
          </p>
          {term.body ? (
            <div className="fba-app-tokens mt-8 text-[15px] leading-[1.75] text-[var(--fba-tx2)]">
              <ArticleMarkdown text={term.body} />
            </div>
          ) : null}
        </article>

        {term.related.length > 0 ? (
          <section aria-labelledby="related-terms" className="mt-12">
            <h2 id="related-terms" className="m-0 text-[18px] font-bold text-[var(--fba-tx)]">
              Related terms
            </h2>
            <ul className="m-0 mt-4 grid list-none grid-cols-2 gap-3 p-0 max-[640px]:grid-cols-1">
              {term.related.map((related) => (
                <li key={related.slug}>
                  <Link
                    href={`/glossary/${related.slug}`}
                    className="block h-full rounded-xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] p-4 no-underline transition-colors hover:border-[var(--fba-bdr2)]"
                  >
                    <span className="block text-[15px] font-bold text-[var(--fba-tx)]">
                      {related.term}
                    </span>
                    <span className="mt-1 block line-clamp-2 text-[13px] leading-[1.55] text-[var(--fba-tx2)]">
                      {related.shortDefinition}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {term.previous || term.next ? (
          <nav
            aria-label="Browse the glossary"
            className="mt-12 flex flex-wrap justify-between gap-4 border-t border-[var(--fba-bdr)] pt-6 text-[14px] font-semibold"
          >
            {term.previous ? (
              <Link href={`/glossary/${term.previous.slug}`} className={linkClass}>
                ← {term.previous.term}
              </Link>
            ) : (
              <span />
            )}
            {term.next ? (
              <Link href={`/glossary/${term.next.slug}`} className={linkClass}>
                {term.next.term} →
              </Link>
            ) : null}
          </nav>
        ) : null}
      </div>
    </div>
  );
}
