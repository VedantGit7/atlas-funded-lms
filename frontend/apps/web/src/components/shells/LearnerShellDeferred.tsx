"use client";

import { DeviceSessionCapture } from "../observability/DeviceSessionCapture";
import { InstallApp } from "../../features/install-app/InstallApp";
import { MarketingCtaRuntime } from "../../features/marketing/MarketingCtaRuntime";

/** The parts of the learner shell that can come after the page, as one download (H16). */
export function LearnerShellDeferred({ pathname, appName }: { pathname: string; appName: string }) {
  return (
    <>
      <DeviceSessionCapture />
      <InstallApp pathname={pathname} appName={appName} />
      <MarketingCtaRuntime isAuthenticated />
    </>
  );
}
