/**
 * schema.org descriptions of public pages, so search engines can show a
 * course or lesson as one. Built from what the page already shows; nothing
 * about any learner.
 */

type JsonLd = Record<string, unknown>;

export type AcademyRef = { name: string | null; origin: string };

function provider(academy: AcademyRef): JsonLd | undefined {
  if (!academy.name) return undefined;
  return { "@type": "EducationalOrganization", name: academy.name, url: `${academy.origin}/` };
}

function withoutEmpty(value: JsonLd): JsonLd {
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, entry]) => entry !== undefined && entry !== null && entry !== "",
    ),
  );
}

export type CourseJsonLdInput = {
  id: string;
  title: string;
  description: string | null;
  shortDescription: string | null;
  accessTier: "FREE" | "PAID";
  priceCents: number | null;
  currency: string | null;
  faqs: ReadonlyArray<{ question: string; answer: string }>;
};

/** A Course, plus an FAQPage when the course has questions and answers. */
export function buildCourseJsonLd(course: CourseJsonLdInput, academy: AcademyRef): JsonLd[] {
  const url = `${academy.origin}/courses/${course.id}`;
  const description = (course.shortDescription ?? course.description ?? "").trim().slice(0, 500);
  const offer =
    course.accessTier === "FREE"
      ? { "@type": "Offer", price: 0, priceCurrency: course.currency ?? "INR", category: "Free" }
      : course.priceCents != null && course.currency
        ? {
            "@type": "Offer",
            price: course.priceCents / 100,
            priceCurrency: course.currency,
            category: "Paid",
          }
        : undefined;

  const result: JsonLd[] = [
    withoutEmpty({
      "@context": "https://schema.org",
      "@type": "Course",
      name: course.title,
      description: description || course.title,
      url,
      provider: provider(academy),
      offers: offer,
    }),
  ];

  const faqs = course.faqs.filter((faq) => faq.question.trim() && faq.answer.trim());
  if (faqs.length > 0) {
    result.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question.trim(),
        acceptedAnswer: { "@type": "Answer", text: faq.answer.trim() },
      })),
    });
  }
  return result;
}

export type LessonJsonLdInput = {
  courseId: string;
  courseTitle: string;
  lessonId: string;
  title: string;
  description: string | null;
  updatedAt: string | null;
};

/** A free preview lesson as an article that belongs to its course. */
export function buildLessonJsonLd(lesson: LessonJsonLdInput, academy: AcademyRef): JsonLd {
  const courseUrl = `${academy.origin}/courses/${lesson.courseId}`;
  return withoutEmpty({
    "@context": "https://schema.org",
    "@type": "Article",
    headline: lesson.title.slice(0, 110),
    description: lesson.description?.trim().slice(0, 500) || undefined,
    url: `${courseUrl}/lessons/${lesson.lessonId}`,
    dateModified: lesson.updatedAt,
    isPartOf: { "@type": "Course", name: lesson.courseTitle, url: courseUrl },
    publisher: provider(academy),
  });
}

export type GlossaryTermJsonLdInput = {
  slug: string;
  term: string;
  shortDefinition: string;
  aliases: readonly string[];
};

/** A DefinedTerm in the academy's glossary (a DefinedTermSet). */
export function buildGlossaryTermJsonLd(
  term: GlossaryTermJsonLdInput,
  academy: AcademyRef,
): JsonLd {
  return withoutEmpty({
    "@context": "https://schema.org",
    "@type": "DefinedTerm",
    name: term.term,
    description: term.shortDefinition,
    alternateName: term.aliases.length > 0 ? [...term.aliases] : undefined,
    url: `${academy.origin}/glossary/${term.slug}`,
    inDefinedTermSet: withoutEmpty({
      "@type": "DefinedTermSet",
      name: academy.name ? `${academy.name} glossary` : "Glossary",
      url: `${academy.origin}/glossary`,
    }),
  });
}

/**
 * JSON for a `<script type="application/ld+json">`. Escapes `<` so text an
 * author typed (for example "</script>") can't end the script early.
 */
export function serializeJsonLd(value: JsonLd | JsonLd[]): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
