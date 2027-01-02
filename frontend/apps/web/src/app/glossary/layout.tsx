import type { ReactNode } from "react";
import { PublicMarketingFrame } from "../../features/public/components/landing/PublicMarketingFrame";

/** The glossary is public, for visitors and members alike (competitor plan #3). */
export default function GlossaryLayout({ children }: { children: ReactNode }) {
  return <PublicMarketingFrame>{children}</PublicMarketingFrame>;
}
