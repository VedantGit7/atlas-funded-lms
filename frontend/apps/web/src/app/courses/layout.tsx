import type { ReactNode } from "react";
import { headers } from "next/headers";
import { LearnerShell } from "../../components/shells/LearnerShell";
import { PublicMarketingFrame } from "../../features/public/components/landing/PublicMarketingFrame";
import { redirectUnauthenticatedToLogin } from "../../lib/server/shell-auth-redirect";
import { hasSignedInViewer } from "../../lib/server/viewer-session";

/**
 * Chapters are for members; the catalogue and course pages aren't. A lesson
 * page decides for itself: a free preview lesson opens for visitors, and any
 * other sends them to sign in.
 */
function isMembersOnlyPath(pathname: string): boolean {
  return /^\/courses\/[^/]+\/modules(\/|$)/.test(pathname);
}

/**
 * Visitors browse the catalogue and each course's page inside the public site
 * (QA review 1 M3, D7); members get the learner app as before. A visitor who
 * opens a chapter link signs in first and comes back to it.
 */
export default async function CoursesLayout({ children }: { children: ReactNode }) {
  if (await hasSignedInViewer()) {
    return <LearnerShell>{children}</LearnerShell>;
  }
  const pathname = (await headers()).get("x-atlas-pathname") ?? "/courses";
  if (isMembersOnlyPath(pathname)) {
    await redirectUnauthenticatedToLogin(pathname);
  }
  return <PublicMarketingFrame>{children}</PublicMarketingFrame>;
}
