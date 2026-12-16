"use client";

import { useEffect, useRef, useState } from "react";

/** The margin design-to-html puts around the page on screen. */
const PAGE_MARGIN = 24;

/** The finished certificate, scaled to the space there is. Locked down: no scripts, no requests. */
export function CertificatePreviewFrame({
  html,
  page,
  title,
}: {
  html: string;
  /** The page in CSS pixels. */
  page: { width: number; height: number };
  title: string;
}) {
  const holderRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    const measure = () => {
      setScale(holder.clientWidth / page.width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(holder);
    return () => {
      observer.disconnect();
    };
  }, [page.width]);

  return (
    <div
      ref={holderRef}
      className="relative w-full overflow-hidden"
      style={{ aspectRatio: `${String(page.width)} / ${String(page.height)}` }}
    >
      <iframe
        title={title}
        srcDoc={html}
        sandbox=""
        tabIndex={-1}
        className="absolute border-0"
        style={{
          width: page.width + PAGE_MARGIN * 2,
          height: page.height + PAGE_MARGIN * 2,
          left: -PAGE_MARGIN * scale,
          top: -PAGE_MARGIN * scale,
          transform: `scale(${String(scale)})`,
          transformOrigin: "top left",
        }}
      />
    </div>
  );
}
