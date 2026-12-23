import { describe, expect, it, vi } from "vitest";
import { createElement } from "../../../frontend/apps/web/node_modules/react";
import { renderToStaticMarkup } from "../../../frontend/apps/web/node_modules/react-dom/server.node.js";

vi.mock("@/lib/client-api", () => ({ clientApi: {}, ClientApiError: class extends Error {} }));

import { VerificationCard } from "../../../frontend/apps/web/src/features/certificates/components/VerificationCard";

const KEEPSAKES = [
  "Download",
  "Add to Apple Wallet",
  "Add to Google Wallet",
  "Add to LinkedIn profile",
  "View Open Badge",
];

function render(status: "issued" | "revoked" | "expired" | "suspended") {
  return renderToStaticMarkup(
    createElement(VerificationCard, {
      data: {
        credentialId: "cred_test",
        certificateId: "018f0000-0000-7000-8000-000000000010",
        status,
        issuedAt: "2026-01-01T00:00:00.000Z",
        verifiedAt: "2026-01-02T00:00:00.000Z",
        issuer: { displayName: "Academy", logoUrl: "/logo.svg" },
        downloadUrl: "/api/v1/public/credentials/cred_test/download",
      },
      verificationUrl: "https://academy.example.test/verify/cred_test",
      openBadgeUrl: "https://academy.example.test/badge",
    }),
  );
}

describe("public certificate page", () => {
  it("offers a valid certificate to keep and show off", () => {
    const html = render("issued");
    for (const label of KEEPSAKES) expect(html).toContain(label);
  });

  it.each([
    ["revoked", "Revoked"],
    ["suspended", "Suspended"],
    ["expired", "Expired"],
  ] as const)("shows a %s one's status and link only", (status, label) => {
    const html = render(status);
    expect(html).toContain(label);
    expect(html).toContain("Share");
    for (const keepsake of KEEPSAKES) expect(html).not.toContain(keepsake);
  });
});
