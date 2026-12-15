/**
 * Starter certificate designs for the Studio gallery (QA S1.12, review 2 H24).
 *
 * Every design is original and vector-built (shapes and text, no artwork), on
 * A4 landscape in millimetres. Type uses the Times New Roman and Arial stacks
 * because the PDF worker renders them with the metric-identical Liberation
 * fonts, so a downloaded PDF lines up with the Studio preview.
 *
 * Text may say `{{academy_name}}`: `starterDocument` fills it with the
 * academy's name when the gallery shows the design or the Studio opens it, so
 * the saved design carries the name as plain text. The other `{{…}}` values
 * are filled when a certificate is issued: name, course, date, credential id.
 */

import type {
  CertificateDesignDocument,
  CertificateDesignElement,
} from "@atlas/contracts/certificates/certificate-design-document";
import type { StarterTemplate } from "./starter-templates";

const SERIF = '"Times New Roman", Times, serif';
const SANS = "Arial, Helvetica, sans-serif";

const PAGE: CertificateDesignDocument["page"] = {
  width: 297,
  height: 210,
  unit: "mm",
  orientation: "landscape",
  safeMm: 10,
};

const VARIABLES: CertificateDesignDocument["variables"] = [
  { key: "recipient_name", label: "Recipient name", sampleValue: "Alex Morgan" },
  { key: "course_title", label: "Course title", sampleValue: "Introduction to Trading" },
  { key: "issue_date", label: "Issue date", sampleValue: "18 July 2026" },
  { key: "credential_id", label: "Certificate ID", sampleValue: "CERT-7K2M9Q" },
];

type Box = { x: number; y: number; width: number; height: number };

type TextOptions = {
  fontFamily?: string;
  fontWeight?: number;
  fontStyle?: string;
  color: string;
  align?: "left" | "center" | "right";
  letterSpacing?: number;
  lineHeight?: number;
  variableKey?: string;
  autoFit?: boolean;
};

function designBuilder() {
  let z = 0;
  const elements: CertificateDesignElement[] = [];

  return {
    elements,
    text(id: string, name: string, box: Box, text: string, fontSize: number, o: TextOptions) {
      elements.push({
        id,
        type: "text",
        name,
        ...box,
        zIndex: ++z,
        text,
        fontFamily: o.fontFamily ?? SERIF,
        fontSize,
        fontWeight: o.fontWeight ?? 400,
        ...(o.fontStyle ? { fontStyle: o.fontStyle } : {}),
        color: o.color,
        align: o.align ?? "center",
        ...(o.letterSpacing != null ? { letterSpacing: o.letterSpacing } : {}),
        ...(o.lineHeight != null ? { lineHeight: o.lineHeight } : {}),
        ...(o.variableKey ? { variableKey: o.variableKey } : {}),
        ...(o.autoFit ? { autoFit: true } : {}),
      });
    },
    rect(
      id: string,
      name: string,
      box: Box,
      style: { fill?: string; stroke?: string; strokeWidth?: number; cornerRadius?: number },
    ) {
      elements.push({ id, type: "shape", shape: "rect", name, ...box, zIndex: ++z, ...style });
    },
    ellipse(
      id: string,
      name: string,
      box: Box,
      style: { fill?: string; stroke?: string; strokeWidth?: number },
    ) {
      elements.push({ id, type: "shape", shape: "ellipse", name, ...box, zIndex: ++z, ...style });
    },
    line(
      id: string,
      name: string,
      x: number,
      y: number,
      width: number,
      stroke: string,
      strokeWidth = 1,
    ) {
      elements.push({
        id,
        type: "shape",
        shape: "line",
        name,
        x,
        y: y - 1,
        width,
        height: 2,
        zIndex: ++z,
        stroke,
        strokeWidth,
      });
    },
    qr(id: string, box: Box) {
      elements.push({
        id,
        type: "qr",
        name: "Verification QR",
        ...box,
        zIndex: ++z,
        valueSource: "verification_url",
      });
    },
  };
}

function starterDesign(
  background: string,
  build: (d: ReturnType<typeof designBuilder>) => void,
): CertificateDesignDocument {
  const d = designBuilder();
  build(d);
  return {
    schemaVersion: 1,
    page: PAGE,
    background: { type: "color", value: background },
    brandKitRef: null,
    variables: VARIABLES,
    rules: [],
    elements: d.elements,
  };
}

/** Navy and antique gold, framed: the traditional completion certificate. */
const classicCompletion = starterDesign("#FBFAF6", (d) => {
  const navy = "#1F2A44";
  const gold = "#B08D57";
  const muted = "#5B6475";
  d.rect(
    "frame-outer",
    "Outer frame",
    { x: 8, y: 8, width: 281, height: 194 },
    {
      stroke: navy,
      strokeWidth: 4,
    },
  );
  d.rect(
    "frame-inner",
    "Inner frame",
    { x: 13, y: 13, width: 271, height: 184 },
    {
      stroke: gold,
      strokeWidth: 1,
    },
  );
  d.text(
    "academy",
    "Academy name",
    { x: 40, y: 26, width: 217, height: 8 },
    "{{academy_name}}",
    15,
    {
      fontFamily: SANS,
      fontWeight: 700,
      color: navy,
      letterSpacing: 4,
    },
  );
  d.text(
    "title",
    "Title",
    { x: 30, y: 40, width: 237, height: 16 },
    "Certificate of Completion",
    46,
    {
      color: navy,
    },
  );
  d.text(
    "lead-in",
    "Lead-in",
    { x: 60, y: 64, width: 177, height: 8 },
    "This is to certify that",
    17,
    {
      fontStyle: "italic",
      color: muted,
    },
  );
  d.text(
    "recipient-name",
    "Recipient name",
    { x: 30, y: 76, width: 237, height: 18 },
    "{{recipient_name}}",
    50,
    { fontWeight: 700, color: navy, variableKey: "recipient_name", autoFit: true },
  );
  d.line("name-rule", "Name rule", 78, 97, 141, gold, 1);
  d.text(
    "completed",
    "Completed line",
    { x: 60, y: 102, width: 177, height: 8 },
    "has successfully completed",
    17,
    {
      fontStyle: "italic",
      color: muted,
    },
  );
  d.text(
    "course-title",
    "Course title",
    { x: 30, y: 113, width: 237, height: 22 },
    "{{course_title}}",
    30,
    { fontWeight: 700, color: navy, lineHeight: 1.15, variableKey: "course_title", autoFit: true },
  );
  d.text("date", "Issue date", { x: 34, y: 155, width: 76, height: 8 }, "{{issue_date}}", 17, {
    color: navy,
    variableKey: "issue_date",
  });
  d.line("date-rule", "Date rule", 34, 165, 76, navy, 1);
  d.text("date-label", "Date label", { x: 34, y: 167, width: 76, height: 6 }, "Date", 12, {
    fontFamily: SANS,
    color: muted,
    letterSpacing: 2,
  });
  d.qr("verification-qr", { x: 136.5, y: 148, width: 24, height: 24 });
  d.text(
    "credential",
    "Credential ID",
    { x: 103.5, y: 174, width: 90, height: 6 },
    "Credential {{credential_id}}",
    11,
    { fontFamily: SANS, color: muted },
  );
  d.line("signature-rule", "Signature rule", 187, 165, 76, navy, 1);
  d.text(
    "signature-label",
    "Signature label",
    { x: 187, y: 167, width: 76, height: 6 },
    "Signature",
    12,
    {
      fontFamily: SANS,
      color: muted,
      letterSpacing: 2,
    },
  );
});

/** A deep blue band down the left, clean sans type on white. */
const modernAchievement = starterDesign("#FFFFFF", (d) => {
  const ink = "#0B1F3A";
  const blue = "#2563EB";
  const muted = "#64748B";
  d.rect("band", "Side band", { x: 0, y: 0, width: 74, height: 210 }, { fill: ink });
  d.text(
    "academy",
    "Academy name",
    { x: 12, y: 20, width: 54, height: 14 },
    "{{academy_name}}",
    15,
    {
      fontFamily: SANS,
      fontWeight: 700,
      color: "#FFFFFF",
      align: "left",
      lineHeight: 1.3,
    },
  );
  d.text(
    "title",
    "Title",
    { x: 12, y: 46, width: 58, height: 32 },
    "Certificate of Achievement",
    25,
    { fontFamily: SANS, fontWeight: 800, color: "#FFFFFF", align: "left", lineHeight: 1.1 },
  );
  d.line("title-rule", "Title accent", 12, 68, 22, blue, 4);
  d.qr("verification-qr", { x: 12, y: 160, width: 26, height: 26 });
  d.text(
    "credential",
    "Credential ID",
    { x: 12, y: 189, width: 58, height: 6 },
    "{{credential_id}}",
    11,
    { fontFamily: SANS, color: "#CBD5E1", align: "left" },
  );
  d.text("awarded", "Awarded to", { x: 92, y: 46, width: 180, height: 7 }, "AWARDED TO", 14, {
    fontFamily: SANS,
    fontWeight: 700,
    color: muted,
    align: "left",
    letterSpacing: 3,
  });
  d.text(
    "recipient-name",
    "Recipient name",
    { x: 92, y: 56, width: 190, height: 18 },
    "{{recipient_name}}",
    48,
    {
      fontFamily: SANS,
      fontWeight: 800,
      color: ink,
      align: "left",
      variableKey: "recipient_name",
      autoFit: true,
    },
  );
  d.text("for", "For line", { x: 92, y: 82, width: 180, height: 7 }, "for completing", 16, {
    fontFamily: SANS,
    color: muted,
    align: "left",
  });
  d.text(
    "course-title",
    "Course title",
    { x: 92, y: 91, width: 190, height: 22 },
    "{{course_title}}",
    30,
    {
      fontFamily: SANS,
      fontWeight: 700,
      color: blue,
      align: "left",
      lineHeight: 1.2,
      variableKey: "course_title",
    },
  );
  d.text("date-label", "Date label", { x: 92, y: 152, width: 70, height: 6 }, "ISSUED", 12, {
    fontFamily: SANS,
    fontWeight: 700,
    color: muted,
    align: "left",
    letterSpacing: 3,
  });
  d.text("date", "Issue date", { x: 92, y: 159, width: 80, height: 8 }, "{{issue_date}}", 18, {
    fontFamily: SANS,
    fontWeight: 700,
    color: ink,
    align: "left",
    variableKey: "issue_date",
  });
  d.line("signature-rule", "Signature rule", 196, 166, 84, ink, 1);
  d.text(
    "signature-label",
    "Signature label",
    { x: 196, y: 169, width: 84, height: 6 },
    "Signature",
    12,
    {
      fontFamily: SANS,
      color: muted,
      align: "left",
    },
  );
});

/** Ivory and gold with a seal: for top marks and distinctions. */
const excellence = starterDesign("#FFFDF7", (d) => {
  const gold = "#A67C2E";
  const ink = "#2B2118";
  const muted = "#6B5E4E";
  d.rect(
    "frame",
    "Frame",
    { x: 10, y: 10, width: 277, height: 190 },
    { stroke: gold, strokeWidth: 2 },
  );
  d.ellipse("seal", "Seal", { x: 130.5, y: 18, width: 36, height: 36 }, { fill: gold });
  d.ellipse(
    "seal-ring",
    "Seal ring",
    { x: 133.5, y: 21, width: 30, height: 30 },
    {
      stroke: "#FFFDF7",
      strokeWidth: 1,
    },
  );
  d.text("seal-text", "Seal text", { x: 130.5, y: 34.4, width: 36, height: 4 }, "EXCELLENCE", 9, {
    fontFamily: SANS,
    fontWeight: 700,
    color: "#FFFFFF",
    letterSpacing: 1,
  });
  d.text(
    "title",
    "Title",
    { x: 30, y: 60, width: 237, height: 15 },
    "Certificate of Excellence",
    42,
    {
      color: ink,
    },
  );
  d.text(
    "academy",
    "Academy name",
    { x: 40, y: 76, width: 217, height: 7 },
    "{{academy_name}}",
    14,
    {
      fontFamily: SANS,
      fontWeight: 700,
      color: gold,
      letterSpacing: 4,
    },
  );
  d.text(
    "recipient-name",
    "Recipient name",
    { x: 30, y: 88, width: 237, height: 19 },
    "{{recipient_name}}",
    52,
    { fontStyle: "italic", color: ink, variableKey: "recipient_name", autoFit: true },
  );
  d.text(
    "recognition",
    "Recognition line",
    { x: 50, y: 112, width: 197, height: 8 },
    "in recognition of outstanding work in",
    17,
    { fontStyle: "italic", color: muted },
  );
  d.text(
    "course-title",
    "Course title",
    { x: 30, y: 122, width: 237, height: 20 },
    "{{course_title}}",
    28,
    { fontWeight: 700, color: ink, lineHeight: 1.15, variableKey: "course_title" },
  );
  d.text("date", "Issue date", { x: 36, y: 160, width: 76, height: 8 }, "{{issue_date}}", 16, {
    color: ink,
    variableKey: "issue_date",
  });
  d.line("date-rule", "Date rule", 36, 170, 76, gold, 1);
  d.text("date-label", "Date label", { x: 36, y: 172, width: 76, height: 6 }, "Date", 12, {
    fontFamily: SANS,
    color: muted,
    letterSpacing: 2,
  });
  d.line("signature-rule", "Signature rule", 185, 170, 76, gold, 1);
  d.text(
    "signature-label",
    "Signature label",
    { x: 185, y: 172, width: 76, height: 6 },
    "Signature",
    12,
    {
      fontFamily: SANS,
      color: muted,
      letterSpacing: 2,
    },
  );
  d.qr("verification-qr", { x: 138.5, y: 156, width: 20, height: 20 });
  d.text(
    "credential",
    "Credential ID",
    { x: 108.5, y: 178, width: 80, height: 6 },
    "{{credential_id}}",
    10,
    { fontFamily: SANS, color: muted },
  );
});

/** Light and friendly, with a teal bar: for live sessions and workshops. */
const participation = starterDesign("#FFFFFF", (d) => {
  const teal = "#0F766E";
  const ink = "#111827";
  const muted = "#6B7280";
  d.rect("top-bar", "Top bar", { x: 0, y: 0, width: 297, height: 7 }, { fill: teal });
  d.text(
    "academy",
    "Academy name",
    { x: 24, y: 24, width: 200, height: 8 },
    "{{academy_name}}",
    16,
    {
      fontFamily: SANS,
      fontWeight: 700,
      color: teal,
      align: "left",
    },
  );
  d.text(
    "title",
    "Title",
    { x: 24, y: 38, width: 250, height: 14 },
    "Certificate of Participation",
    38,
    { fontFamily: SANS, fontWeight: 700, color: ink, align: "left" },
  );
  d.text("presented", "Presented to", { x: 24, y: 70, width: 200, height: 7 }, "Presented to", 16, {
    fontFamily: SANS,
    color: muted,
    align: "left",
  });
  d.text(
    "recipient-name",
    "Recipient name",
    { x: 24, y: 79, width: 250, height: 17 },
    "{{recipient_name}}",
    46,
    {
      fontFamily: SANS,
      fontWeight: 700,
      color: ink,
      align: "left",
      variableKey: "recipient_name",
      autoFit: true,
    },
  );
  d.text(
    "took-part",
    "Took part line",
    { x: 24, y: 102, width: 200, height: 7 },
    "for taking part in",
    16,
    {
      fontFamily: SANS,
      color: muted,
      align: "left",
    },
  );
  d.text(
    "course-title",
    "Course title",
    { x: 24, y: 111, width: 250, height: 20 },
    "{{course_title}}",
    28,
    {
      fontFamily: SANS,
      fontWeight: 700,
      color: teal,
      align: "left",
      lineHeight: 1.2,
      variableKey: "course_title",
    },
  );
  d.line("divider", "Divider", 24, 152, 249, "#E5E7EB", 1);
  d.text("date-label", "Date label", { x: 24, y: 160, width: 70, height: 6 }, "Date", 12, {
    fontFamily: SANS,
    color: muted,
    align: "left",
  });
  d.text("date", "Issue date", { x: 24, y: 167, width: 90, height: 8 }, "{{issue_date}}", 17, {
    fontFamily: SANS,
    fontWeight: 700,
    color: ink,
    align: "left",
    variableKey: "issue_date",
  });
  d.text(
    "credential-label",
    "Credential label",
    { x: 130, y: 160, width: 90, height: 6 },
    "Credential",
    12,
    {
      fontFamily: SANS,
      color: muted,
      align: "left",
    },
  );
  d.text(
    "credential",
    "Credential ID",
    { x: 130, y: 167, width: 90, height: 8 },
    "{{credential_id}}",
    15,
    {
      fontFamily: SANS,
      fontWeight: 700,
      color: ink,
      align: "left",
    },
  );
  d.qr("verification-qr", { x: 249, y: 158, width: 24, height: 24 });
});

export const CATALOG_STARTERS: StarterTemplate[] = [
  {
    id: "classic-completion",
    name: "Classic Completion",
    description: "Navy frame and gold rules, for finishing a course.",
    homeFeatured: true,
    previewKind: "completion",
    category: "completion",
    document: classicCompletion,
  },
  {
    id: "modern-achievement",
    name: "Modern Achievement",
    description: "A deep blue side band with clean, bold type.",
    homeFeatured: true,
    previewKind: "modern",
    category: "achievement",
    document: modernAchievement,
  },
  {
    id: "excellence-seal",
    name: "Excellence Seal",
    description: "Ivory and gold with a seal, for top marks.",
    previewKind: "excellence",
    category: "excellence",
    document: excellence,
  },
  {
    id: "participation-bar",
    name: "Participation",
    description: "Light and friendly, for live sessions and workshops.",
    previewKind: "participation",
    category: "participation",
    document: participation,
  },
];
