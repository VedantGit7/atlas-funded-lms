import { serializeJsonLd } from "./structured-data";

/** Structured data for search engines. Renders nothing visible. */
export function JsonLdScript({
  data,
}: {
  data: Record<string, unknown> | Record<string, unknown>[];
}) {
  return (
    <script
      type="application/ld+json"
      // serializeJsonLd escapes "<", so page text can't close the script tag.
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
