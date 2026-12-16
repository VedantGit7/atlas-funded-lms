/**
 * Reads the text of a PDF page with its exact place, size, colour and font,
 * from the page's drawing steps (PDF.js calls the list an operator list).
 *
 * The steps are replayed rather than asking PDF.js for its plain text, because
 * a certificate import has to know which steps drew each word: the words that
 * become live fields are then left out when the background is drawn, so
 * whatever was behind them stays untouched.
 *
 * Positions are in CSS pixels (96 per inch) from the page's top left.
 */

type Matrix = readonly [number, number, number, number, number, number];

export type PdfOperatorList = { fnArray: ArrayLike<number>; argsArray: readonly unknown[] };
export type PdfOps = Readonly<Record<string, number>>;

export type PdfFont = {
  name?: string | undefined;
  isSerifFont?: boolean | undefined;
  isType3Font?: boolean | undefined;
  vertical?: boolean | undefined;
  fontMatrix?: readonly number[] | undefined;
};

/** A letter, and where it starts and ends along the line from its piece's start. */
type Letter = { text: string; start: number; end: number };

/** One step that draws text. */
type TextPiece = {
  op: number;
  letters: Letter[];
  /** Start and end of the text along its baseline, and its baseline. */
  x: number;
  y: number;
  endX: number;
  endY: number;
  angle: number;
  size: number;
  color: string;
  font: string;
  serif: boolean;
  /** Drawn straight after this step, with no new position in between. */
  after: number | null;
};

export type PdfTextLine = {
  id: string;
  text: string;
  x: number;
  /** The baseline. */
  y: number;
  width: number;
  /** Clockwise, in degrees. */
  angle: number;
  size: number;
  /** Extra space between letters. */
  letterSpacing: number;
  color: string;
  /** The font's name in the PDF, without its subset prefix. */
  font: string;
  serif: boolean;
  /** The steps that draw this line. */
  ops: number[];
  /** Lines that can only be left out of the background together with this one. */
  linked: string[];
};

export type PdfBox = { x: number; y: number; width: number; height: number };
export type PdfPageText = { lines: PdfTextLine[]; boxes: PdfBox[] };

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

function toMatrix(value: unknown): Matrix | null {
  const list =
    Array.isArray(value) || ArrayBuffer.isView(value) ? Array.from(value as number[]) : [];
  return list.length === 6 && list.every((n) => Number.isFinite(n))
    ? (list as unknown as Matrix)
    : null;
}

type State = {
  ctm: Matrix;
  textMatrix: Matrix;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
  fontId: string;
  fontSize: number;
  charSpacing: number;
  wordSpacing: number;
  hScale: number;
  leading: number;
  rise: number;
  mode: number;
  color: string;
};

const startState = (ctm: Matrix): State => ({
  ctm,
  textMatrix: IDENTITY,
  x: 0,
  y: 0,
  lineX: 0,
  lineY: 0,
  fontId: "",
  fontSize: 0,
  charSpacing: 0,
  wordSpacing: 0,
  hScale: 1,
  leading: 0,
  rise: 0,
  mode: 0,
  color: "#000000",
});

/** Text that is there but not drawn, such as a scan's hidden reading of itself. */
const INVISIBLE_TEXT = 3;

type Glyph = { unicode?: string; width?: number; isSpace?: boolean };

function replay(
  list: PdfOperatorList,
  ops: PdfOps,
  getFont: (id: string) => PdfFont | null,
  pageTransform: Matrix,
): { pieces: TextPiece[]; boxes: PdfBox[] } {
  const pieces: TextPiece[] = [];
  const boxes: PdfBox[] = [];
  const names = new Map(Object.entries(ops).map(([name, code]) => [code, name]));
  const stack: State[] = [];
  let state = startState(pageTransform);
  let after: number | null = null;

  const save = () => {
    stack.push({ ...state });
  };
  const restore = () => {
    state = stack.pop() ?? state;
  };
  const moveText = (x: number, y: number) => {
    state.lineX += x;
    state.lineY += y;
    state.x = state.lineX;
    state.y = state.lineY;
    after = null;
  };

  const showText = (op: number, glyphs: ReadonlyArray<Glyph | number | null>) => {
    const font = getFont(state.fontId);
    const unit = font?.fontMatrix?.[0] ?? 0.001;
    const direction = state.fontSize < 0 ? -1 : 1;
    const size = Math.abs(state.fontSize);
    const whole = multiply(state.ctm, state.textMatrix);
    const along = Math.hypot(whole[0], whole[1]);
    const toPixels = state.hScale * along;
    const letters: Letter[] = [];
    let advance = 0;
    for (const glyph of glyphs) {
      if (typeof glyph === "number") {
        advance -= (glyph * size) / 1000;
        continue;
      }
      if (!glyph) continue;
      const spacing = (glyph.isSpace ? state.wordSpacing : 0) + state.charSpacing;
      const width = (glyph.width ?? 0) * Math.abs(unit) * size;
      if (glyph.unicode) {
        letters.push({
          text: glyph.unicode,
          start: advance * toPixels,
          end: (advance + width) * toPixels,
        });
      }
      advance += width + spacing;
    }
    const distance = advance * state.hScale * direction;
    const [x, y] = apply(whole, state.x, state.y + state.rise);
    const [endX, endY] = apply(whole, state.x + distance, state.y + state.rise);
    state.x += distance;

    const visible = state.mode % 4 !== INVISIBLE_TEXT && !font?.vertical;
    if (letters.length > 0 && visible) {
      pieces.push({
        op,
        letters,
        x,
        y,
        endX,
        endY,
        angle: along > 0 ? (Math.atan2(whole[1], whole[0]) * 180) / Math.PI : 0,
        size: size * Math.hypot(whole[2], whole[3]),
        color: state.color,
        font: (font?.name ?? "").replace(/^[A-Z]{6}\+/, ""),
        serif: font?.isSerifFont ?? false,
        after,
      });
      after = op;
    }
  };

  for (let op = 0; op < list.fnArray.length; op += 1) {
    const args = (list.argsArray[op] ?? []) as unknown[];
    const number = (index: number) => Number(args[index] ?? 0);
    switch (names.get(list.fnArray[op] ?? -1)) {
      case "save":
      case "beginGroup":
        save();
        break;
      case "restore":
      case "endGroup":
      case "paintFormXObjectEnd":
        restore();
        break;
      case "transform":
        state.ctm = multiply(state.ctm, toMatrix(args) ?? IDENTITY);
        break;
      case "paintFormXObjectBegin":
        save();
        state.ctm = multiply(state.ctm, toMatrix(args[0]) ?? IDENTITY);
        break;
      case "beginText":
        state.textMatrix = IDENTITY;
        state.x = state.y = state.lineX = state.lineY = 0;
        after = null;
        break;
      case "setTextMatrix":
        state.textMatrix = toMatrix(args[0]) ?? toMatrix(args) ?? IDENTITY;
        state.x = state.y = state.lineX = state.lineY = 0;
        after = null;
        break;
      case "moveText":
        moveText(number(0), number(1));
        break;
      case "setLeadingMoveText":
        state.leading = number(1);
        moveText(number(0), number(1));
        break;
      case "nextLine":
        moveText(0, state.leading);
        break;
      case "setLeading":
        state.leading = -number(0);
        break;
      case "setFont":
        state.fontId = typeof args[0] === "string" ? args[0] : "";
        state.fontSize = number(1);
        break;
      case "setCharSpacing":
        state.charSpacing = number(0);
        break;
      case "setWordSpacing":
        state.wordSpacing = number(0);
        break;
      case "setHScale":
        state.hScale = number(0) / 100;
        break;
      case "setTextRise":
        state.rise = number(0);
        break;
      case "setTextRenderingMode":
        state.mode = number(0);
        break;
      case "setFillRGBColor":
        if (typeof args[0] === "string" && /^#[0-9a-f]{6}$/i.test(args[0])) state.color = args[0];
        break;
      case "constructPath": {
        const bounds = args[2];
        if (bounds && ArrayBuffer.isView(bounds)) {
          const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = Array.from(bounds as unknown as number[]);
          const corners = [
            apply(state.ctm, x0, y0),
            apply(state.ctm, x1, y0),
            apply(state.ctm, x0, y1),
            apply(state.ctm, x1, y1),
          ];
          const xs = corners.map((corner) => corner[0]);
          const ys = corners.map((corner) => corner[1]);
          const box = {
            x: Math.min(...xs),
            y: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs),
            height: Math.max(...ys) - Math.min(...ys),
          };
          if (Object.values(box).every((value) => Number.isFinite(value))) boxes.push(box);
        }
        break;
      }
      case "showText":
        showText(op, (args[0] ?? []) as ReadonlyArray<Glyph | number | null>);
        break;
      default:
        break;
    }
  }
  return { pieces, boxes };
}

/** How far `to` starts past the end of `from` along the line, and off its baseline. */
function offsetBetween(from: TextPiece, to: TextPiece): { gap: number; drop: number } {
  const radians = (from.angle * Math.PI) / 180;
  const dx = to.x - from.endX;
  const dy = to.y - from.endY;
  return {
    gap: dx * Math.cos(radians) + dy * Math.sin(radians),
    drop: Math.abs(-dx * Math.sin(radians) + dy * Math.cos(radians)),
  };
}

function continuesLine(from: TextPiece, to: TextPiece): boolean {
  if (Math.abs(from.angle - to.angle) > 0.5 || Math.abs(from.size - to.size) > from.size * 0.05) {
    return false;
  }
  const sameLook = from.font === to.font && from.color === to.color;
  const { gap, drop } = offsetBetween(from, to);
  return sameLook && drop < from.size * 0.2 && gap > -from.size * 0.6 && gap < from.size * 1.6;
}

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

function toLine(pieces: TextPiece[], id: string): PdfTextLine {
  const first = pieces[0] as TextPiece;
  const radians = (first.angle * Math.PI) / 180;
  const letters = pieces.flatMap((piece) => {
    const from = (piece.x - first.x) * Math.cos(radians) + (piece.y - first.y) * Math.sin(radians);
    return piece.letters.map((letter) => ({
      text: letter.text,
      start: from + letter.start,
      end: from + letter.end,
    }));
  });
  const gaps = letters.slice(1).map((letter, index) => letter.start - (letters[index]?.end ?? 0));
  // Letters set apart evenly are letter spacing; only a wider step is a space.
  const usual = letters.length > 3 ? median(gaps) : 0;
  let text = "";
  letters.forEach((letter, index) => {
    const gap = gaps[index - 1] ?? 0;
    if (index > 0 && gap > Math.max(usual, 0) + first.size * 0.2) text += " ";
    text += letter.text;
  });
  const end = letters[letters.length - 1]?.end ?? 0;
  return {
    id,
    text: text.replace(/\s+/g, " ").trim(),
    x: first.x,
    y: first.y,
    width: Math.abs(end),
    angle: Math.abs(first.angle) < 0.1 ? 0 : first.angle,
    size: first.size,
    letterSpacing: Math.abs(usual) > first.size * 0.01 ? usual : 0,
    color: first.color.toLowerCase(),
    font: first.font,
    serif: first.serif,
    ops: pieces.map((piece) => piece.op),
    linked: [],
  };
}

export function readPdfPageText(
  list: PdfOperatorList,
  ops: PdfOps,
  getFont: (id: string) => PdfFont | null,
  pageTransform: readonly number[],
): PdfPageText {
  const { pieces, boxes } = replay(list, ops, getFont, toMatrix(pageTransform) ?? IDENTITY);

  const groups: TextPiece[][] = [];
  for (const piece of pieces) {
    const group = groups[groups.length - 1];
    const previous = group?.[group.length - 1];
    if (group && previous && continuesLine(previous, piece)) group.push(piece);
    else groups.push([piece]);
  }

  const lines = groups.map((group, index) => toLine(group, `line-${String(index + 1)}`));
  const lineOfOp = new Map(lines.flatMap((line) => line.ops.map((op) => [op, line] as const)));
  // Text placed straight after other text moves when that text is left out, so
  // the two can only be left out together.
  for (const piece of pieces) {
    if (piece.after === null) continue;
    const before = lineOfOp.get(piece.after);
    const line = lineOfOp.get(piece.op);
    if (before && line && before !== line && !before.linked.includes(line.id)) {
      before.linked.push(line.id);
    }
  }
  return { lines: lines.filter((line) => line.text.length > 0), boxes };
}

/** The steps to leave out of the background when `lines` become live. */
export function hiddenSteps(lines: readonly PdfTextLine[]): Set<number> {
  return new Set(lines.flatMap((line) => line.ops));
}
