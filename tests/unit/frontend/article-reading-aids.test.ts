import { describe, expect, it } from "vitest";
import {
  articleHeadings,
  articleReadingMinutes,
  keyPointsOf,
} from "../../../frontend/apps/web/src/features/lessons/article-markdown";

describe("articleHeadings", () => {
  it("lists headings with unique link targets", () => {
    const text = "# Risk\n\nText.\n\n## Position **size**\n\nMore.\n\n# Risk\n";
    expect(articleHeadings(text)).toEqual([
      { id: "lesson-risk", level: 2, text: "Risk" },
      { id: "lesson-position-size", level: 3, text: "Position size" },
      { id: "lesson-risk-2", level: 2, text: "Risk" },
    ]);
  });
});

describe("articleReadingMinutes", () => {
  it("counts about 200 words a minute, at least one", () => {
    expect(articleReadingMinutes("A short note.")).toBe(1);
    expect(articleReadingMinutes(Array.from({ length: 1000 }, () => "word").join(" "))).toBe(5);
  });

  it("leaves out code and image addresses", () => {
    const words = Array.from({ length: 400 }, () => "word").join(" ");
    const code = "```\n" + Array.from({ length: 2000 }, () => "x").join(" ") + "\n```";
    expect(
      articleReadingMinutes(`${words}\n\n${code}\n\n![chart](https://example.com/a.png)`),
    ).toBe(2);
  });
});

describe("keyPointsOf", () => {
  it("reads a quote that starts with Key points as the summary box", () => {
    expect(keyPointsOf(["**Key points**", "- Risk 1% a trade", "- Always set a stop"])).toEqual({
      title: "Key points",
      points: ["Risk 1% a trade", "Always set a stop"],
    });
    expect(keyPointsOf(["Key takeaways:", "1. One"])?.title).toBe("Key takeaways");
  });

  it("leaves ordinary quotes alone", () => {
    expect(keyPointsOf(["The trend is your friend"])).toBe(null);
    expect(keyPointsOf(["**Key points**"])).toBe(null);
  });
});
