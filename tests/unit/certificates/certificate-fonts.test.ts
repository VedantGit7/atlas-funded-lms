import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createEmptyDesignDocument,
  type CertificateDesignDocument,
  type CertificateDesignElement,
} from "@atlas/contracts/certificates/certificate-design-document";
import {
  CERTIFICATE_FONT_FACES,
  certificateFontFaceRule,
} from "@atlas/contracts/certificates/certificate-fonts.catalog";
import {
  fontFromStoredName,
  storedFontName,
} from "../../../frontend/apps/web/src/features/certificates/certificate-builder/certificate-fonts-client";
import { certificateDesignProblems } from "../../../frontend/apps/web/src/features/certificates/certificate-builder/design-problems";
import { previewData } from "../../../frontend/apps/web/src/features/certificates/certificate-builder/render/studio-preview";
import { readFontFile } from "../../../frontend/apps/web/src/features/certificates/certificate-builder/read-font-file";
import { createStudioStore } from "../../../frontend/apps/web/src/features/certificates/certificate-builder/studio-store";

const webFonts = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../frontend/apps/web/public/fonts",
);

/** A font file with only the tables the reader looks at. */
function fontBytes(font: {
  family: string;
  weight: number;
  italic?: boolean;
  restricted?: boolean;
  range?: [number, number];
}): ArrayBuffer {
  const os2 = Buffer.alloc(64);
  os2.writeUInt16BE(font.weight, 4);
  os2.writeUInt16BE(font.restricted ? 2 : 0, 8);
  os2.writeUInt16BE(font.italic ? 1 : 0, 62);
  const label = Buffer.from(font.family, "utf16le").swap16();
  const name = Buffer.alloc(18 + label.length);
  name.writeUInt16BE(1, 2);
  name.writeUInt16BE(18, 4);
  [3, 1, 0x0409, 16, label.length, 0].forEach((value, index) =>
    name.writeUInt16BE(value, 6 + index * 2),
  );
  label.copy(name, 18);
  const fvar = Buffer.alloc(36);
  if (font.range) {
    fvar.writeUInt16BE(16, 4);
    fvar.writeUInt16BE(1, 8);
    fvar.writeUInt16BE(20, 10);
    fvar.write("wght", 16, "latin1");
    fvar.writeInt32BE(font.range[0] * 65536, 20);
    fvar.writeInt32BE(font.range[1] * 65536, 28);
  }
  const tables = [
    ["OS/2", os2],
    ["name", name],
    ...(font.range ? [["fvar", fvar] as const] : []),
  ] as const;
  const head = Buffer.alloc(12 + tables.length * 16);
  head.writeUInt32BE(0x00010000, 0);
  head.writeUInt16BE(tables.length, 4);
  let offset = head.length;
  tables.forEach(([tag, body], index) => {
    const entry = 12 + index * 16;
    head.write(tag, entry, "latin1");
    head.writeUInt32BE(offset, entry + 8);
    head.writeUInt32BE(body.length, entry + 12);
    offset += body.length;
  });
  return new Uint8Array(Buffer.concat([head, ...tables.map(([, body]) => body)])).buffer;
}

describe("certificate fonts", () => {
  it("has the same files for the PDF maker as for the website", () => {
    const stored = JSON.parse(
      readFileSync(
        path.join(
          webFonts,
          "../../../../../backend/apps/api/src/server/certificates/certificate-font-files.json",
        ),
        "utf8",
      ),
    ) as Record<string, string>;
    expect(Object.keys(stored).sort()).toEqual(CERTIFICATE_FONT_FACES.map((f) => f.file).sort());
    for (const [file, data] of Object.entries(stored)) {
      expect(readFileSync(path.join(webFonts, file)).toString("base64") === data, file).toBe(true);
    }
  });

  it("writes a font into the page only from plain font data", () => {
    const face = { family: "My Font", weight: "400", style: "normal" };
    expect(certificateFontFaceRule({ ...face, data: "data:font/woff2;base64,AAAA" })).toContain(
      '@font-face{font-family:"My Font"',
    );
    expect(certificateFontFaceRule({ ...face, data: "https://example.com/a.woff2" })).toBe("");
    expect(
      certificateFontFaceRule({
        ...face,
        family: 'x"}body{display:none}',
        data: "data:font/woff2;base64,AAAA",
      }),
    ).toBe("");
  });

  it("reads a font's own name, weight and style", () => {
    expect(
      readFontFile(fontBytes({ family: "DM Sans", weight: 600, italic: true }), "anything.ttf"),
    ).toMatchObject({ family: "DM Sans", weight: "600", style: "italic", extension: "ttf" });
    expect(
      readFontFile(fontBytes({ family: "DM Sans", weight: 400, range: [100, 900] }), "v.ttf")
        .weight,
    ).toBe("100 900");
    const woff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, ...new Array<number>(16).fill(0)]);
    expect(readFontFile(woff2.buffer, "Montserrat-SemiBold.woff2")).toMatchObject({
      family: "Montserrat",
      weight: "600",
      contentType: "font/woff2",
    });
  });

  it("refuses a font that may not be embedded, and a file that is no font", () => {
    expect(() =>
      readFontFile(fontBytes({ family: "Locked", weight: 400, restricted: true }), "l.ttf"),
    ).toThrow("licence");
    expect(() => readFontFile(new Uint8Array(64).buffer, "x.ttf")).toThrow("TTF, OTF or WOFF2");
  });

  it("keeps what a font is in its stored name", () => {
    const font = readFontFile(
      fontBytes({ family: "DM Sans", weight: 400, range: [100, 900] }),
      "v.ttf",
    );
    expect(storedFontName(font)).toBe("DM Sans-100..900-normal.ttf");
    expect(fontFromStoredName(storedFontName(font), "/api/v1/certificate-fonts/1")).toEqual({
      family: "DM Sans",
      weight: "100 900",
      style: "normal",
      src: "/api/v1/certificate-fonts/1",
    });
  });

  it("carries an uploaded font in the design only while it is used", () => {
    const font = { family: "Great Vibes", weight: "400", style: "normal" as const, src: "/f" };
    const store = createStudioStore(designWith(nameText()));
    store.setFont("name", '"Great Vibes", Arial, sans-serif', [font]);
    expect(store.toDocument().fonts).toEqual([font]);
    store.setFont("name", "Arial, Helvetica, sans-serif", [font]);
    expect(store.toDocument().fonts).toBeUndefined();
    store.undo();
    expect(store.toDocument().fonts).toEqual([font]);
  });
});

function nameText(values: Partial<CertificateDesignElement> = {}): CertificateDesignElement {
  return {
    id: "name",
    type: "text",
    name: "Learner's name",
    x: 50,
    y: 80,
    width: 200,
    height: 20,
    zIndex: 1,
    text: "{{recipient_name}}",
    variableKey: "recipient_name",
    fontFamily: "Manrope, Arial, sans-serif",
    fontSize: 40,
    fontWeight: 700,
    color: "#000000",
    align: "center",
    ...values,
  } as CertificateDesignElement;
}

const qr = (values: Partial<CertificateDesignElement> = {}): CertificateDesignElement =>
  ({
    id: "qr",
    type: "qr",
    valueSource: "verification_url",
    x: 240,
    y: 150,
    width: 28,
    height: 28,
    zIndex: 2,
    ...values,
  }) as CertificateDesignElement;

function designWith(...elements: CertificateDesignElement[]): CertificateDesignDocument {
  return { ...createEmptyDesignDocument(), elements };
}

describe("previews", () => {
  it("shows sample details for a design that has none, and the longest ones on request", () => {
    const { variables: _unused, ...design } = designWith(nameText());
    expect(previewData(design, "sample")).toMatchObject({ recipient_name: "Alex Morgan" });
    expect(previewData(design, "short")).toMatchObject({ recipient_name: "Jo Li" });
    expect(previewData(design, "long")["recipient_name"]?.length).toBeGreaterThan(45);
  });
});

describe("checks before publishing", () => {
  it("finds nothing wrong with a good design", () => {
    expect(certificateDesignProblems(designWith(nameText(), qr()))).toEqual([]);
  });

  it.each<[string, CertificateDesignDocument, string]>([
    ["no name", designWith(qr()), "learner's name"],
    ["no QR code", designWith(nameText()), "no QR code"],
    ["a tiny QR code", designWith(nameText(), qr({ width: 12, height: 12 })), "12 mm"],
    ["a QR code off the page", designWith(nameText(), qr({ x: 290 })), "off the page"],
    ["a name off the page", designWith(nameText({ x: 200 }), qr()), "off the edge"],
    [
      "a covered QR code",
      designWith(
        nameText(),
        qr(),
        qr({ id: "s", type: "shape", shape: "rect", fill: "#fff", zIndex: 3 } as never),
      ),
      "covers the QR code",
    ],
    [
      "a font nobody has",
      designWith(nameText({ fontFamily: '"Great Vibes", Arial' } as never), qr()),
      "Great Vibes",
    ],
  ])("points out %s", (_what, design, words) => {
    const problems = certificateDesignProblems(design);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(words);
  });
});
