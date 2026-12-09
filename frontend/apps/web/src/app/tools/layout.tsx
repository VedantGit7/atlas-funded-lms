import type { ReactNode } from "react";
import { headers } from "next/headers";
import { LearnerShell } from "../../components/shells/LearnerShell";
import { PublicMarketingFrame } from "../../features/public/components/landing/PublicMarketingFrame";
import { redirectUnauthenticatedToLogin } from "../../lib/server/shell-auth-redirect";
import { hasSignedInViewer } from "../../lib/server/viewer-session";

/** The journal and habit tracker save to the learner's account. */
function isMembersOnlyPath(pathname: string): boolean {
  return /^\/tools\/(journal|habits)(\/|$)/.test(pathname);
}

/**
 * The free tools (QA review 1 D4). Members use them in the learner app.
 * Visitors get the hub and the risk calculator inside the public site; the
 * journal and habit tracker ask them to sign in first.
 */
export default async function ToolsLayout({ children }: { children: ReactNode }) {
  if (await hasSignedInViewer()) {
    return <LearnerShell>{children}</LearnerShell>;
  }
  const pathname = (await headers()).get("x-atlas-pathname") ?? "/tools";
  if (isMembersOnlyPath(pathname)) {
    await redirectUnauthenticatedToLogin(pathname);
  }
  return (
    <PublicMarketingFrame>
      <div className="fba-app-tokens px-7 pb-24 pt-12 max-[768px]:px-4 max-[768px]:pt-8">
        {children}
      </div>
    </PublicMarketingFrame>
  );
}
