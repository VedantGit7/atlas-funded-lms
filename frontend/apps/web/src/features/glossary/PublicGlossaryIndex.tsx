import Link from "next/link";
import { Search } from "lucide-react";
import type { PublicGlossaryListResponse } from "@atlas/contracts/glossary/glossary.schemas";
import { GLOSSARY_ALPHABET, groupGlossaryByLetter } from "./glossary-model";

type Props = { data: PublicGlossaryListResponse["data"]; q: string | null };

const linkClass =
  "text-[var(--fba-ind-tx)] no-underline hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)]";

/**
 * The academy's glossary A to Z (competitor plan #3): search, today's term,
 * a jump list of letters and every published term with its short meaning.
 */
export function PublicGlossaryIndex({ data, q }: Props) {
  const groups = groupGlossaryByLetter(data.items);

  return (
    <div className="px-7 pb-24 pt-16 max-[768px]:px-4 max-[768px]:pt-10">
      <div className="mx-auto max-w-[1100px]">
        <header className="grid grid-cols-[minmax(0,1fr)_360px] items-end gap-10 max-[960px]:grid-cols-1">
          <div>
            <h1 className="m-0 text-[40px] font-extrabold leading-[1.1] text-[var(--fba-tx)] max-[768px]:text-[30px]">
              Trading glossary
            </h1>
            <p className="m-0 mt-3 max-w-[560px] text-base leading-[1.7] text-[var(--fba-tx2)]">
              Plain meanings for the words you meet in our lessons, from A to Z.
            </p>
            <form action="/glossary" method="get" role="search" className="mt-6 max-w-[480px]">
              <label htmlFor="glossary-search" className="sr-only">
                Search the glossary
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fba-tx3)]"
                  aria-hidden="true"
                />
                <input
                  id="glossary-search"
                  name="q"
                  type="search"
                  defaultValue={q ?? ""}
                  placeholder="Search a word, such as drawdown"
                  className="w-full rounded-xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] py-3 pl-10 pr-4 text-[15px] text-[var(--fba-tx)] outline-none placeholder:text-[var(--fba-tx3)] focus:border-[var(--fba-ind)]"
                />
              </div>
            </form>
          </div>

          {data.termOfTheDay && !q ? (
            <Link
              href={`/glossary/${data.termOfTheDay.slug}`}
              className="group block rounded-2xl border-[1.5px] border-[var(--fba-ind)] bg-[var(--fba-ind-l)] p-6 no-underline transition-transform hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
              <span className="block text-[13px] font-semibold text-[var(--fba-ind-tx)]">
                Term of the day
              </span>
              <span className="mt-2 block text-[22px] font-extrabold leading-tight text-[var(--fba-tx)]">
                {data.termOfTheDay.term}
              </span>
              <span className="mt-2 block text-[14px] leading-[1.65] text-[var(--fba-tx2)]">
                {data.termOfTheDay.shortDefinition}
              </span>
            </Link>
          ) : null}
        </header>

        {q ? (
          <p className="m-0 mt-8 text-[14px] text-[var(--fba-tx2)]">
            {data.items.length === 0
              ? `No terms match “${q}”.`
              : `${String(data.items.length)} ${data.items.length === 1 ? "term matches" : "terms match"} “${q}”.`}{" "}
            <Link href="/glossary" className={linkClass}>
              See every term
            </Link>
          </p>
        ) : null}

        {groups.length > 0 ? (
          <nav
            aria-label="Jump to a letter"
            className="sticky top-[62px] z-10 -mx-2 mt-10 flex flex-wrap gap-1 border-b border-[var(--fba-bdr)] bg-[var(--fba-bg)] px-2 py-3"
          >
            {GLOSSARY_ALPHABET.map((letter) => {
              const group = groups.find((entry) => entry.letter === letter);
              return group ? (
                <a
                  key={letter}
                  href={`#${group.anchor}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[13px] font-bold text-[var(--fba-tx)] no-underline hover:bg-[var(--fba-bg2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--fba-ind)]"
                >
                  {letter}
                </a>
              ) : (
                <span
                  key={letter}
                  aria-hidden="true"
                  className="flex h-8 w-8 items-center justify-center text-[13px] text-[var(--fba-tx3)] opacity-50"
                >
                  {letter}
                </span>
              );
            })}
          </nav>
        ) : !q ? (
          <p className="m-0 mt-10 text-[15px] text-[var(--fba-tx2)]">
            The glossary is being written. Check back soon.
          </p>
        ) : null}

        <div className="mt-8 space-y-12">
          {groups.map((group) => (
            <section key={group.letter} aria-labelledby={group.anchor} className="scroll-mt-32">
              <h2
                id={group.anchor}
                className="m-0 border-b border-[var(--fba-bdr)] pb-2 text-[28px] font-extrabold text-[var(--fba-tx)]"
              >
                {group.letter}
              </h2>
              <ul className="m-0 mt-2 grid list-none grid-cols-2 gap-x-10 p-0 max-[768px]:grid-cols-1">
                {group.terms.map((term) => (
                  <li key={term.slug} className="border-b border-[var(--fba-bdr)] py-4">
                    <Link
                      href={`/glossary/${term.slug}`}
                      className="text-[16px] font-bold text-[var(--fba-tx)] no-underline hover:text-[var(--fba-ind-tx)] hover:underline"
                    >
                      {term.term}
                    </Link>
                    <p className="m-0 mt-1 line-clamp-2 text-[14px] leading-[1.6] text-[var(--fba-tx2)]">
                      {term.shortDefinition}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
