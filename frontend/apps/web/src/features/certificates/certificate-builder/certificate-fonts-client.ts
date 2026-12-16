import type { certificateFontListResponseSchema } from "@atlas/contracts/certificates/certificate-fonts.schemas";
import {
  CERTIFICATE_FONT_UNICODE_RANGES,
  certificateFacesFor,
  certificateFontFaceRule,
  primaryFontFamily,
} from "@atlas/contracts/certificates/certificate-fonts.catalog";
import type {
  CertificateDesignDocument,
  CertificateDesignFont,
} from "@atlas/contracts/certificates/certificate-design-document";
import { observable, runInAction } from "mobx";
import type { z } from "zod";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import { parseFontName } from "../certificate-import/match-font";
import { readFontFile, type FontFileDetails } from "./read-font-file";

export const CERTIFICATE_FONT_ACCEPT = ".ttf,.otf,.woff2,font/ttf,font/otf,font/woff2";
const CERTIFICATE_FONT_MAX_BYTES = 2 * 1024 * 1024;

type FontListResponse = z.infer<typeof certificateFontListResponseSchema>;

const STORED_NAME = /^(.+)-(\d{1,4})(?:\.\.(\d{1,4}))?-(normal|italic)\.[a-z0-9]+$/;

/** The stored file name carries what the font is: "DM Sans-100..900-normal.ttf". */
export function storedFontName(font: FontFileDetails): string {
  return `${font.family}-${font.weight.replace(" ", "..")}-${font.style}.${font.extension}`;
}

export function fontFromStoredName(fileName: string, src: string): CertificateDesignFont {
  const match = STORED_NAME.exec(fileName);
  if (match?.[1] && match[2]) {
    return {
      family: match[1],
      weight: match[3] ? `${match[2]} ${match[3]}` : match[2],
      style: match[4] === "italic" ? "italic" : "normal",
      src,
    };
  }
  const named = parseFontName(fileName.replace(/\.[^.]+$/, ""));
  return {
    family: named.family,
    weight: String(named.weight),
    style: named.italic ? "italic" : "normal",
    src,
  };
}

/** The fonts this academy has uploaded; a newer upload of the same face wins. */
export async function listUploadedFonts(): Promise<CertificateDesignFont[]> {
  const response = await clientApi.get<FontListResponse>("/api/v1/certificate-fonts");
  const faces = new Map<string, CertificateDesignFont>();
  for (const item of response.data) {
    const font = fontFromStoredName(item.fileName, item.src);
    faces.set(`${font.family}|${font.weight}|${font.style}`, font);
  }
  return [...faces.values()];
}

/** Checks a font file, uploads it privately, and returns what a design stores. */
export async function uploadCertificateFont(file: File): Promise<CertificateDesignFont> {
  const refuse = (message: string) =>
    new ClientApiError("VALIDATION_ERROR", 400, "client", message);
  if (file.size === 0) throw refuse("This file is empty. Choose another font.");
  if (file.size > CERTIFICATE_FONT_MAX_BYTES) throw refuse("Use a font smaller than 2 MB.");
  const bytes = await file.arrayBuffer();
  const details = readFontFile(bytes, file.name);
  try {
    await new FontFace(details.family, bytes).load();
  } catch {
    throw refuse("This font file can't be opened. Choose another file.");
  }

  const signed = await clientApi.post<{
    data: {
      asset: { id: string };
      upload: { url: string; requiredHeaders: Record<string, string> };
    };
  }>(
    "/api/v1/certificate-fonts/upload",
    {
      fileName: storedFontName(details),
      contentType: details.contentType,
      sizeBytes: file.size,
    },
    "certificate-font-upload",
    { silent: true },
  );
  const stored = await fetch(signed.data.upload.url, {
    method: "PUT",
    headers: signed.data.upload.requiredHeaders,
    body: file,
  });
  if (!stored.ok) throw new Error("The font couldn't be uploaded. Try again.");
  const confirmed = await clientApi.post<{ data: { fileName: string; src: string } }>(
    "/api/v1/certificate-fonts/confirm",
    { assetReferenceId: signed.data.asset.id },
    "certificate-font-confirm",
    { silent: true },
  );
  return {
    family: details.family,
    weight: details.weight,
    style: details.style,
    src: confirmed.data.src,
  };
}

export function designFontFamilies(doc: CertificateDesignDocument): string[] {
  return [
    ...new Set(
      doc.elements.flatMap((element) => (element.type === "text" ? [element.fontFamily] : [])),
    ),
  ];
}

/** Goes up when a font becomes ready, so drawn text is measured again. */
export const loadedFontVersion = observable.box(0);
const loading = new Map<string, Promise<void>>();

/**
 * Makes these fonts usable on this page, the same files the PDF maker uses.
 * A font that fails to load leaves its stand-in, as before.
 */
export async function loadCertificateFonts(
  fontFamilies: readonly string[],
  uploaded: readonly CertificateDesignFont[] = [],
): Promise<void> {
  const wanted = new Set(fontFamilies.map((family) => primaryFontFamily(family)));
  const own = uploaded.filter((font) => wanted.has(font.family));
  const replaced = new Set(own.map((font) => font.family));
  const faces = [
    ...own.map((font) => ({ ...font, url: font.src, unicodeRange: undefined })),
    ...certificateFacesFor(fontFamilies)
      .filter((face) => !replaced.has(face.family))
      .map((face) => ({
        ...face,
        url: `/fonts/${face.file}`,
        unicodeRange: CERTIFICATE_FONT_UNICODE_RANGES[face.subset],
      })),
  ];
  await Promise.all(
    faces.map((face) => {
      const key = `${face.family}|${face.url}`;
      const current = loading.get(key);
      if (current) return current;
      const font = new FontFace(face.family, `url(${JSON.stringify(face.url)})`, {
        weight: face.weight,
        style: face.style,
        ...(face.unicodeRange ? { unicodeRange: face.unicodeRange } : {}),
      });
      const task = font.load().then(
        () => {
          document.fonts.add(font);
          runInAction(() => {
            loadedFontVersion.set(loadedFontVersion.get() + 1);
          });
        },
        () => {
          loading.delete(key);
        },
      );
      loading.set(key, task);
      return task;
    }),
  );
}

export async function fileAsDataUrl(src: string, problem: string): Promise<string> {
  const response = await fetch(src, { credentials: "same-origin" });
  if (!response.ok) throw new Error(problem);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      reject(new Error(problem));
    };
    reader.readAsDataURL(blob);
  });
}

const builtInData = new Map<string, Promise<string>>();

/**
 * The design's fonts as CSS for the locked-down preview, which can't fetch
 * anything. Uploaded fonts must already be embedded (embedUploadedFiles).
 */
export async function previewFontCss(doc: CertificateDesignDocument): Promise<string> {
  const families = designFontFamilies(doc);
  const used = new Set(families.map((family) => primaryFontFamily(family)));
  const uploaded = (doc.fonts ?? []).filter((font) => used.has(font.family));
  const replaced = new Set(uploaded.map((font) => font.family));
  const builtIn = await Promise.all(
    certificateFacesFor(families)
      .filter((face) => !replaced.has(face.family))
      .map(async (face) => {
        const data =
          builtInData.get(face.file) ??
          fileAsDataUrl(`/fonts/${face.file}`, "A font couldn't be loaded. Try again.");
        builtInData.set(face.file, data);
        try {
          const loaded = await data;
          return certificateFontFaceRule({
            ...face,
            data: loaded.replace(/^data:[^;,]*/, "data:font/woff2"),
            unicodeRange: CERTIFICATE_FONT_UNICODE_RANGES[face.subset],
          });
        } catch (error) {
          builtInData.delete(face.file);
          throw error;
        }
      }),
  );
  return [
    ...uploaded.map((font) => certificateFontFaceRule({ ...font, data: font.src })),
    ...builtIn,
  ]
    .filter(Boolean)
    .join("\n");
}
