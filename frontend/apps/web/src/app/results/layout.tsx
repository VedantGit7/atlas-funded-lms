import type { ReactNode } from "react";
import { PublicMarketingFrame } from "../../features/public/components/landing/PublicMarketingFrame";

/** The results wall is public, for visitors and members alike (competitor plan #17). */
export default function ResultsLayout({ children }: { children: ReactNode }) {
  return <PublicMarketingFrame>{children}</PublicMarketingFrame>;
}
