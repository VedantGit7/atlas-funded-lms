/** The details a certificate fills in by itself, and how a file can ask for them. */

export type CertificateFieldKey =
  | "recipient_name"
  | "course_title"
  | "issue_date"
  | "credential_id"
  | "verification_url";

export const CERTIFICATE_FIELDS: ReadonlyArray<{
  key: CertificateFieldKey;
  label: string;
  /** What to type in the design. */
  tag: string;
  sampleValue: string;
  names: readonly string[];
}> = [
  {
    key: "recipient_name",
    label: "Learner's name",
    tag: "{{name}}",
    sampleValue: "Alex Morgan",
    names: [
      ...["name", "fullname", "recipientname", "recipient", "learnername", "learner"],
      ...["studentname", "student", "participantname", "participant", "candidatename"],
      ...["candidate", "attendeename", "attendee", "holdername", "yourname", "yournamehere"],
      ...["nameofrecipient", "nameofstudent", "nameoflearner", "nameofparticipant"],
    ],
  },
  {
    key: "course_title",
    label: "Course title",
    tag: "{{course}}",
    sampleValue: "Introduction to Trading",
    names: [
      ...["course", "coursetitle", "coursename", "nameofcourse", "class", "classname"],
      ...["program", "programname", "programme", "programmename", "training", "trainingname"],
    ],
  },
  {
    key: "issue_date",
    label: "Issue date",
    tag: "{{date}}",
    sampleValue: "18 July 2026",
    names: [
      ...["date", "issuedate", "dateissued", "dateofissue", "issuedon", "issued", "awarddate"],
      ...["completiondate", "datecompleted", "dateofcompletion", "dateformatted"],
    ],
  },
  {
    key: "credential_id",
    label: "Certificate ID",
    tag: "{{certificate_id}}",
    // As long as a real one, so its box gets sized for it.
    sampleValue: "cred_0123456789abcdef0123456789abcdef",
    names: [
      ...["certificateid", "certid", "id", "credentialid", "certificatenumber", "certificateno"],
      ...["certificatecode", "serialnumber", "serialno"],
    ],
  },
  {
    key: "verification_url",
    label: "Verification link",
    tag: "{{verification_url}}",
    sampleValue: "https://verify.example.com/preview",
    names: ["verificationurl", "verificationlink", "verifyurl", "verifylink", "link", "url"],
  },
];

const QR_NAMES = ["qr", "qrcode", "verificationqr", "verificationqrcode", "scancode"];

/** Wording that stands for a detail even without brackets. */
const SAMPLE_WORDING: Record<string, CertificateFieldKey> = {
  fullname: "recipient_name",
  yourname: "recipient_name",
  yournamehere: "recipient_name",
  recipientname: "recipient_name",
  learnername: "recipient_name",
  studentname: "recipient_name",
  participantname: "recipient_name",
  candidatename: "recipient_name",
  nameofrecipient: "recipient_name",
  namesurname: "recipient_name",
  coursename: "course_title",
  coursetitle: "course_title",
  nameofcourse: "course_title",
  issuedate: "issue_date",
  dateofissue: "issue_date",
  ddmmyyyy: "issue_date",
  mmddyyyy: "issue_date",
  certificateid: "credential_id",
  certificatenumber: "credential_id",
};

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** How many slips separate two words; two letters the wrong way round count as one. */
function editDistance(a: string, b: string): number {
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      next.push(
        Math.min(
          (row[j] ?? 0) + 1,
          (next[j - 1] ?? 0) + 1,
          (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
          swapped ? (before[j - 2] ?? 0) + 1 : Infinity,
        ),
      );
    }
    before = row;
    row = next;
  }
  return row[b.length] ?? 0;
}

type FieldMatch = { key: CertificateFieldKey | "qr"; exact: boolean };

/** Which detail a tag's name asks for; a near miss such as "nmae" is a guess. */
export function matchFieldName(name: string): FieldMatch | null {
  const wanted = plain(name);
  if (!wanted) return null;
  if (QR_NAMES.includes(wanted)) return { key: "qr", exact: true };
  const exact = CERTIFICATE_FIELDS.find((field) => field.names.includes(wanted));
  if (exact) return { key: exact.key, exact: true };

  let best: { key: CertificateFieldKey; distance: number } | null = null;
  for (const field of CERTIFICATE_FIELDS) {
    for (const candidate of field.names) {
      if (candidate.length < 4) continue;
      const distance = editDistance(wanted, candidate);
      if (distance <= 2 && distance < candidate.length / 2 && distance < (best?.distance ?? 3)) {
        best = { key: field.key, distance };
      }
    }
  }
  return best ? { key: best.key, exact: false } : null;
}

/** Double curly brackets always mean a detail; the other kinds only when the name is known. */
const TAG =
  /\{\s*\{([^{}]{1,48})\}\s*\}|<\s*<([^<>]{1,48})>\s*>|«([^«»]{1,48})»|\[\s*\[([^[\]]{1,48})\]\s*\]|\{([^{}]{1,48})\}|\[([^[\]]{1,48})\]/g;

export type LineReading =
  | { kind: "fixed" }
  /** Fills in by itself. `template` uses the designer's own variable names. */
  | {
      kind: "field";
      template: string;
      keys: CertificateFieldKey[];
      sure: boolean;
      /** Guessed from plain words, with no tag. */
      untagged?: true;
    }
  | { kind: "qr"; sure: boolean }
  /** Has a tag, but not one a certificate knows. */
  | { kind: "unknown"; tag: string };

export function readLineFields(text: string): LineReading {
  const keys: CertificateFieldKey[] = [];
  const seen = { qr: false, sure: true, unknown: "" };
  const template = text.replace(TAG, (whole: string, ...groups: Array<string | undefined>) => {
    const index = groups.slice(0, 6).findIndex((group) => group !== undefined);
    const match = matchFieldName(groups[index] ?? "");
    const certain = index < 4;
    if (!match || (!certain && !match.exact)) {
      if (certain) seen.unknown ||= whole;
      return whole;
    }
    if (!match.exact) seen.sure = false;
    if (match.key === "qr") {
      seen.qr = true;
      return whole;
    }
    keys.push(match.key);
    return `{{${match.key}}}`;
  });

  if (seen.qr) return { kind: "qr", sure: seen.sure };
  if (keys.length > 0) return { kind: "field", template, keys, sure: seen.sure };
  if (seen.unknown) return { kind: "unknown", tag: seen.unknown };
  const sample = SAMPLE_WORDING[plain(text)];
  if (sample) {
    return {
      kind: "field",
      template: `{{${sample}}}`,
      keys: [sample],
      sure: false,
      untagged: true,
    };
  }
  return { kind: "fixed" };
}

/** With a date tag in the file, the words "Date of issue" are its label, not a second date. */
export function keepLabels<Line extends { reading: LineReading }>(lines: readonly Line[]): Line[] {
  const tagged = new Set(
    lines.flatMap(({ reading }) =>
      reading.kind === "field" && !reading.untagged ? reading.keys : [],
    ),
  );
  return lines.map((line) =>
    line.reading.kind === "field" &&
    line.reading.untagged &&
    line.reading.keys.every((key) => tagged.has(key))
      ? { ...line, reading: { kind: "fixed" } }
      : line,
  );
}
