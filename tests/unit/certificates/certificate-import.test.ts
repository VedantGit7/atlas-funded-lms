import { describe, expect, it } from "vitest";
import { certificateDesignDocumentSchema } from "@atlas/contracts/certificates/certificate-design-document";
import {
  buildImportedDesign,
  linesLeavingPicture,
  type ImportedLine,
  type LineRole,
} from "../../../frontend/apps/web/src/features/certificates/certificate-import/build-imported-design";
import {
  keepLabels,
  readLineFields,
} from "../../../frontend/apps/web/src/features/certificates/certificate-import/certificate-fields";
import { fontForLine } from "../../../frontend/apps/web/src/features/certificates/certificate-import/import-fonts";
import {
  matchFont,
  parseFontName,
} from "../../../frontend/apps/web/src/features/certificates/certificate-import/match-font";
import {
  hiddenSteps,
  readPdfPageText,
} from "../../../frontend/apps/web/src/features/certificates/certificate-import/pdf-page-text";
import { shadeOf } from "../../../frontend/apps/web/src/features/certificates/certificate-import/picture-shade";
import {
  certificateFileKind,
  pageForPicture,
  standardPageSize,
} from "../../../frontend/apps/web/src/features/certificates/certificate-import/read-certificate-file";
import { PX_PER_MM } from "../../../frontend/apps/web/src/features/certificates/certificate-builder/studio-units";

const A4 = { width: 297 * PX_PER_MM, height: 210 * PX_PER_MM };

const OPS = {
  save: 10,
  restore: 11,
  transform: 12,
  setCharSpacing: 33,
  beginText: 31,
  endText: 32,
  setFont: 37,
  setTextRenderingMode: 38,
  moveText: 40,
  setTextMatrix: 42,
  showText: 44,
  setFillRGBColor: 59,
  constructPath: 91,
};

type Step = [keyof typeof OPS, unknown[]?];

/** A page 1000 px wide whose letters are all half as wide as they are tall. */
function read(steps: Step[]) {
  return readPdfPageText(
    {
      fnArray: steps.map(([name]) => OPS[name]),
      argsArray: steps.map(([, args]) => args ?? null),
    },
    OPS,
    () => ({ name: "ABCDEF+Arial-BoldMT" }),
    [1, 0, 0, -1, 0, 700],
  );
}

const glyphs = (text: string) =>
  Array.from(text, (unicode) => ({ unicode, width: 500, isSpace: unicode === " " }));
const at = (x: number, y: number): Step => [
  "setTextMatrix",
  [new Float32Array([1, 0, 0, 1, x, y])],
];

describe("reading a PDF page's text", () => {
  it("gives the place, size, colour and font, with the subset prefix removed", () => {
    const { lines } = read([
      ["setFillRGBColor", ["#1E6BFF"]],
      ["beginText"],
      ["setFont", ["f1", 40]],
      at(100, 300),
      ["showText", [glyphs("{{name}}")]],
    ]);
    expect(lines).toMatchObject([
      { text: "{{name}}", x: 100, y: 400, width: 160, size: 40, color: "#1e6bff", angle: 0 },
    ]);
    expect(lines[0]?.font).toBe("Arial-BoldMT");
  });

  it("joins letters drawn one at a time, and keeps letter spacing apart from spaces", () => {
    const letters = Array.from("MY NAME").flatMap((letter, index): Step[] =>
      letter === " " ? [] : [at(100 + index * 13, 300), ["showText", [glyphs(letter)]]],
    );
    const { lines } = read([["setFont", ["f1", 20]], ...letters]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ text: "MY NAME" });
    expect(lines[0]?.letterSpacing).toBeCloseTo(3);
    expect(lines[0]?.ops).toHaveLength(6);
  });

  it("ignores a scan's hidden text", () => {
    const { lines } = read([
      ["setFont", ["f1", 20]],
      ["setTextRenderingMode", [3]],
      at(0, 0),
      ["showText", [glyphs("hidden")]],
    ]);
    expect(lines).toEqual([]);
  });

  it("links text that only has its place from the text before it", () => {
    const { lines } = read([
      ["setFont", ["f1", 20]],
      at(100, 300),
      ["showText", [glyphs("{{name}}")]],
      ["setFillRGBColor", ["#ff0000"]],
      ["showText", [glyphs(" passed")]],
    ]);
    expect(lines.map((line) => line.text)).toEqual(["{{name}}", "passed"]);
    expect(lines[0]?.linked).toEqual([lines[1]?.id]);
  });
});

describe("recognising details in the text", () => {
  it.each([
    ["{{name}}", "{{recipient_name}}"],
    ["{{ Student Name }}", "{{recipient_name}}"],
    ["Awarded on {{Date of Issue}}", "Awarded on {{issue_date}}"],
    ["[Course Name]", "{{course_title}}"],
    ["<<certificate id>>", "{{credential_id}}"],
    ["«Full Name»", "{{recipient_name}}"],
  ])("reads %s", (text, template) => {
    expect(readLineFields(text)).toMatchObject({ kind: "field", template, sure: true });
  });

  it("guesses at a typo and at sample wording, and says it is a guess", () => {
    expect(readLineFields("{{nmae}}")).toMatchObject({ keys: ["recipient_name"], sure: false });
    expect(readLineFields("Student Name")).toMatchObject({ keys: ["recipient_name"], sure: false });
  });

  it("takes such wording for a label when the file has a tag for the same detail", () => {
    const kinds = (...texts: string[]) =>
      keepLabels(texts.map((text) => ({ reading: readLineFields(text) }))).map(
        ({ reading }) => reading.kind,
      );
    expect(kinds("{{date}}", "Date of issue")).toEqual(["field", "fixed"]);
    expect(kinds("Certificate ID", "No. {{certificate_id}}")).toEqual(["fixed", "field"]);
    expect(kinds("{{name}}", "Date of issue")).toEqual(["field", "field"]);
    expect(kinds("{{name}}", "{{nmae}}")).toEqual(["field", "field"]);
  });

  it("finds the QR code's place", () => {
    expect(readLineFields("{{QR code}}")).toEqual({ kind: "qr", sure: true });
  });

  it("leaves ordinary wording and brackets alone, and reports a tag it doesn't know", () => {
    expect(readLineFields("This certifies that")).toEqual({ kind: "fixed" });
    expect(readLineFields("Level 2 [advanced]")).toEqual({ kind: "fixed" });
    expect(readLineFields("{{favourite_colour}}")).toEqual({
      kind: "unknown",
      tag: "{{favourite_colour}}",
    });
  });
});

describe("matching fonts", () => {
  it.each([
    ["Montserrat-SemiBoldItalic", { family: "Montserrat", weight: 600, italic: true }],
    ["OpenSans-ExtraBold", { family: "Open Sans", weight: 800, italic: false }],
    ["TimesNewRomanPS-BoldMT", { family: "Times New Roman", weight: 700, italic: false }],
    ["Manrope-ExtraLight-Bold", { family: "Manrope", weight: 700, italic: false }],
    ["ArialMT", { family: "Arial", weight: 400, italic: false }],
    ["TiBo", { family: "Times", weight: 700, italic: false }],
  ])("splits %s", (name, expected) => {
    expect(parseFontName(name)).toEqual(expected);
  });

  it("uses the same font when there is one, else the nearest in style", () => {
    expect(matchFont("CormorantGaramond-Bold", true)).toMatchObject({
      family: "Cormorant Garamond",
      exact: true,
    });
    expect(matchFont("GreatVibes-Regular", false)).toMatchObject({ family: "Arial", exact: false });
    expect(matchFont("Bodoni-Regular", true)).toMatchObject({
      family: "Times New Roman",
      exact: false,
    });
    expect(matchFont("GreatVibes-Regular", false, [{ family: "Great Vibes" }])).toMatchObject({
      value: '"Great Vibes", Arial, sans-serif',
      exact: true,
    });
  });

  it("takes the weight that gives the width in the file, not a wrong name", () => {
    const line = lineOf({ text: "Certificate", width: 140, size: 20, font: "Manrope-ExtraLight" });
    const measure = ({ fontWeight }: { fontWeight: number }) => ({
      width: 100 + fontWeight / 10,
      ascent: 18,
      descent: 5,
    });
    const match = matchFont(line.font, false);
    expect(match.weight).toBe(200);
    expect(fontForLine(line, match, measure).weight).toBe(400);
  });
});

function lineOf(values: Partial<ImportedLine> & { text: string }): ImportedLine {
  return {
    id: values.text,
    x: 100,
    y: 200,
    width: 200,
    angle: 0,
    size: 20,
    letterSpacing: 0,
    color: "#0a1f3d",
    font: "ArialMT",
    serif: false,
    ops: [1],
    linked: [],
    reading: readLineFields(values.text),
    ...values,
  };
}

function build(
  lines: ImportedLine[],
  options: {
    roles?: Record<string, LineRole>;
    boxes?: { x: number; y: number; width: number; height: number }[];
    add?: ("recipient_name" | "qr")[];
    isDark?: () => boolean;
  } = {},
) {
  return certificateDesignDocumentSchema.parse(
    buildImportedDesign({
      lines,
      roles: options.roles ?? {},
      boxes: options.boxes ?? [],
      page: A4,
      background: "/api/v1/certificate-images/x",
      fontFor: () => ({ value: "Arial, Helvetica, sans-serif", weight: 700, italic: false }),
      measure: ({ fontSize }) => ({ width: 1, ascent: fontSize * 0.9, descent: fontSize * 0.3 }),
      uploadedFonts: [
        { family: "Unused", weight: "400", style: "normal", src: "/api/v1/certificate-fonts/x" },
      ],
      add: options.add ?? [],
      isDark: options.isDark ?? (() => false),
    }),
  );
}

describe("building the design", () => {
  it("keeps a centred name centred, with room for a longer one, on the same baseline", () => {
    const name = lineOf({ text: "{{name}}", x: A4.width / 2 - 100, y: 360, size: 48 });
    const design = build([lineOf({ text: "Certificate" }), name]);
    expect(design.page).toMatchObject({ width: 297, height: 210, unit: "mm" });
    expect(design.elements).toHaveLength(1);
    const [element] = design.elements;
    expect(element).toMatchObject({
      type: "text",
      name: "Learner's name",
      variableKey: "recipient_name",
      align: "center",
      fontSize: 48,
      fontWeight: 700,
      color: "#0a1f3d",
    });
    if (element?.type !== "text") throw new Error("expected text");
    expect(element.x + element.width / 2).toBeCloseTo(148.5, 0);
    expect(element.width).toBeGreaterThan(250);
    // Line height 1.6, ascent 0.9 and descent 0.3 put the baseline 1.1 em down.
    expect(element.y * PX_PER_MM + 48 * 1.1).toBeCloseTo(360, 0);
  });

  it("stops a field before other words on its level", () => {
    const design = build([
      lineOf({ text: "{{date}}", x: 100, y: 600, width: 60 }),
      lineOf({ text: "Director", x: 500, y: 600, width: 80 }),
      lineOf({ text: "Date of issue", x: 100, y: 630, width: 90 }),
    ]);
    const [date] = design.elements;
    expect(date).toMatchObject({ align: "left" });
    expect(((date?.x ?? 0) + (date?.width ?? 0)) * PX_PER_MM).toBeLessThan(500);
  });

  it("keeps the words around a field in the same line", () => {
    const [element] = build([lineOf({ text: "has completed {{course}} with us" })]).elements;
    expect(element).toMatchObject({
      name: "Course title",
      text: "has completed {{course_title}} with us",
    });
    expect(element).not.toHaveProperty("variableKey");
  });

  it("fits the QR code to the square around its tag, else makes it 28 mm", () => {
    const tag = lineOf({ text: "{{qr}}", x: 930, y: 655, width: 36, size: 12 });
    const square = { x: 890, y: 590, width: 120, height: 120 };
    const [inSquare] = build([tag], { boxes: [{ x: 0, y: 0, ...A4 }, square] }).elements;
    expect(inSquare).toMatchObject({ type: "qr", valueSource: "verification_url" });
    expect((inSquare?.x ?? 0) * PX_PER_MM).toBeGreaterThan(890);
    expect((inSquare?.width ?? 0) * PX_PER_MM).toBeCloseTo(108, 0);
    expect(build([tag]).elements[0]?.width).toBeCloseTo(28);
  });

  it("removes a field's shadow copy, and frees text that would move with it", () => {
    const name = lineOf({ id: "a", text: "{{name}}", linked: ["c"] });
    const shadow = lineOf({ id: "b", text: "{{name}}", x: 102, y: 202, ops: [2] });
    const joined = lineOf({ id: "c", text: "passed", ops: [3] });
    const leaving = linesLeavingPicture([name, shadow, joined], {});
    expect(leaving.live.map((line) => line.id)).toEqual(["a"]);
    expect(leaving.copies.map((line) => line.id)).toEqual(["b"]);
    expect(leaving.pulled.map((line) => line.id)).toEqual(["c"]);
    expect([...hiddenSteps([name, shadow, joined])]).toEqual([1, 2, 3]);
    expect(build([name, shadow, joined]).elements).toHaveLength(2);
  });

  it("follows the person's choices, and adds what the file has no place for", () => {
    const design = build([lineOf({ text: "Jane Doe" }), lineOf({ text: "{{date}}", y: 400 })], {
      roles: { "Jane Doe": "recipient_name", "{{date}}": "picture" },
      add: ["qr"],
    });
    expect(design.elements.map((element) => element.type)).toEqual(["text", "qr"]);
    expect(design.elements[0]).toMatchObject({ variableKey: "recipient_name" });
    expect(design.fonts).toBeUndefined();
  });

  it("adds words in a colour that can be read on the artwork", () => {
    const colour = (isDark: () => boolean) =>
      build([], { add: ["recipient_name"], isDark }).elements[0];
    expect(colour(() => true)).toMatchObject({ color: "#ffffff" });
    expect(colour(() => false)).toMatchObject({ color: "#1a1f26" });
    // Two pixels: a navy one, then a white one.
    const pixels = { data: [10, 31, 61, 255, 255, 255, 255, 255], width: 2, height: 1 };
    expect(shadeOf(pixels, { x: 0, y: 0, width: 1, height: 1 })).toBeLessThan(0.02);
    expect(shadeOf(pixels, { x: 1, y: 0, width: 1, height: 1 })).toBeCloseTo(1);
  });

  it("keeps turned text turned", () => {
    const [element] = build([lineOf({ text: "{{certificate_id}}", angle: -90 })]).elements;
    expect(element).toMatchObject({ rotation: -90, align: "left" });
  });
});

describe("recognising files", () => {
  const bytes = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));

  it("goes by what a file holds, and says what to do with other kinds", () => {
    expect(certificateFileKind(bytes("%PDF-1.7"), "a.png")).toBe("pdf");
    expect(certificateFileKind(bytes("\x89PNG\r\n"), "a.pdf")).toBe("picture");
    expect(certificateFileKind(bytes("PK\x03\x04"), "design.pptx")).toMatchObject({
      problem: expect.stringContaining("Save this file as a PDF") as unknown,
    });
    expect(certificateFileKind(bytes("8BPS"), "design.psd")).toMatchObject({
      problem: expect.stringContaining("Export this design as a PDF") as unknown,
    });
  });

  it("snaps a page to A4 or Letter when it is nearly that, and not otherwise", () => {
    expect(standardPageSize({ width: 1123, height: 794 })).toEqual(A4);
    const slide = { width: 1280, height: 720 };
    expect(standardPageSize(slide)).toBe(slide);
    expect(pageForPicture({ width: 2480, height: 3508 }).height).toBeCloseTo(A4.width);
  });
});
