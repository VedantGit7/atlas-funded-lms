/** Who the preview is for: the design's own samples, or the extremes it must survive. */
export type PreviewSample = "sample" | "short" | "long";

export const PREVIEW_SAMPLES: ReadonlyArray<{ id: PreviewSample; label: string }> = [
  { id: "sample", label: "Sample" },
  { id: "short", label: "Short name" },
  { id: "long", label: "Long name and course" },
];
