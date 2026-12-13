"use client";

import dynamic from "next/dynamic";

/** Loaded after hydration, so it adds nothing to a learner's first load (audit H16). */
export const LazySessionKeepAlive = dynamic(
  () => import("./SessionKeepAlive").then((module) => module.SessionKeepAlive),
  { ssr: false },
);
