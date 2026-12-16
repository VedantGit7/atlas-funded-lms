#!/usr/bin/env node
/**
 * Copies the certificate fonts into the file the PDF maker reads: the worker
 * and API images do not carry the website's `public/fonts`. The list is
 * certificate-fonts.catalog.ts. `--check` fails when the copy is out of date.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const certificates = new URL("../backend/apps/api/src/server/certificates/", import.meta.url);
const fonts = new URL("../frontend/apps/web/public/fonts/", import.meta.url);
const target = fileURLToPath(new URL("certificate-font-files.json", certificates));

const catalog = readFileSync(new URL("certificate-fonts.catalog.ts", certificates), "utf8");
const files = [...catalog.matchAll(/file: "([a-z0-9./-]+\.woff2)"/g)].map((match) => match[1]);
if (files.length === 0) throw new Error("No font files found in certificate-fonts.catalog.ts");

const content = `${JSON.stringify(
  Object.fromEntries(
    files.sort().map((file) => [file, readFileSync(new URL(file, fonts)).toString("base64")]),
  ),
  null,
  2,
)}\n`;

if (process.argv.includes("--check")) {
  const current = existsSync(target) ? readFileSync(target, "utf8").replaceAll("\r\n", "\n") : "";
  if (current !== content) {
    console.error("Certificate fonts are out of date: run node scripts/sync-certificate-fonts.mjs");
    process.exit(1);
  }
} else {
  writeFileSync(target, content);
}
console.info(`Certificate fonts: ${String(files.length)} files`);
