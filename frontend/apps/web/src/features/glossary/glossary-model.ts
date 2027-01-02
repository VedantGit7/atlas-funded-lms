import type { PublicGlossaryTerm } from "@atlas/contracts/glossary/glossary.schemas";

export type GlossaryLetterGroup = { letter: string; anchor: string; terms: PublicGlossaryTerm[] };

/** The letter a term is filed under: A to Z, or "#" for numbers and symbols. */
export function glossaryLetterOf(term: string): string {
  const first = term
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .charAt(0)
    .toUpperCase();
  return /^[A-Z]$/.test(first) ? first : "#";
}

/** Terms grouped A to Z, with "#" first, each group in alphabetical order. */
export function groupGlossaryByLetter(terms: PublicGlossaryTerm[]): GlossaryLetterGroup[] {
  const groups = new Map<string, PublicGlossaryTerm[]>();
  for (const term of terms) {
    const letter = glossaryLetterOf(term.term);
    groups.set(letter, [...(groups.get(letter) ?? []), term]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "#" ? -1 : b === "#" ? 1 : a.localeCompare(b)))
    .map(([letter, items]) => ({
      letter,
      anchor: letter === "#" ? "letter-0" : `letter-${letter.toLowerCase()}`,
      terms: [...items].sort((a, b) =>
        a.term.localeCompare(b.term, undefined, { sensitivity: "base" }),
      ),
    }));
}

export const GLOSSARY_ALPHABET = [
  "#",
  ...Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index)),
];
