"use client";

import { useState } from "react";

const linkClassName =
  "inline-flex items-center rounded-[9px] border-[1.5px] border-[var(--fba-bdr)] px-3.5 py-2 text-[13px] font-semibold text-[var(--fba-tx)] no-underline transition-[background-color,transform] hover:bg-[var(--fba-bg2)] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)] motion-reduce:transition-none";

/** Share a free preview lesson: WhatsApp, X, LinkedIn, or copy the link. */
export function ShareLessonLinks({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const encodedUrl = encodeURIComponent(url);
  const text = encodeURIComponent(`${title} ${url}`);
  const targets = [
    { label: "WhatsApp", href: `https://wa.me/?text=${text}` },
    {
      label: "X",
      href: `https://x.com/intent/post?text=${encodeURIComponent(title)}&url=${encodedUrl}`,
    },
    {
      label: "LinkedIn",
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    },
  ];

  return (
    <section aria-labelledby="share-title" className="mt-12">
      <h2 id="share-title" className="m-0 mb-3 text-[15px] font-bold text-[var(--fba-tx)]">
        Share this lesson
      </h2>
      <div className="flex flex-wrap gap-2">
        {targets.map((target) => (
          <a
            key={target.label}
            href={target.href}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClassName}
          >
            {target.label}
          </a>
        ))}
        <button
          type="button"
          className={`${linkClassName} cursor-pointer bg-transparent`}
          onClick={() => {
            void navigator.clipboard
              .writeText(url)
              .then(() => {
                setCopied(true);
                window.setTimeout(() => {
                  setCopied(false);
                }, 2500);
              })
              .catch(() => {
                setCopied(false);
              });
          }}
        >
          {copied ? "Link copied" : "Copy link"}
        </button>
      </div>
      <p role="status" className="sr-only">
        {copied ? "Link copied" : ""}
      </p>
    </section>
  );
}
