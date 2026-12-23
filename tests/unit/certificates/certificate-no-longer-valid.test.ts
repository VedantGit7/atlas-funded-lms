import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  certificate: vi.fn(),
  walletPass: vi.fn(),
  roleGrant: vi.fn(),
}));

vi.mock("@atlas/authorization", () => ({
  findRolePermissionGrant: mocks.roleGrant,
  enforceEntitlement: vi.fn(),
}));
vi.mock("@atlas/domain-branding", () => ({
  readRuntimeBrandingProjection: async () => ({ issuerName: "Academy", publicName: "Academy" }),
}));
vi.mock("../../../backend/apps/api/src/server/certificates/certificate.repository", () => ({
  certificateRepository: {
    findCertificateById: mocks.certificate,
    findCertificateByCredentialId: mocks.certificate,
    findWalletPass: mocks.walletPass,
    findTemplateById: vi.fn(),
    insertCredentialVerification: vi.fn(),
    upsertWalletPass: vi.fn(),
  },
}));
vi.mock("../../../backend/apps/api/src/server/certificates/certificate-pdf-store", () => ({
  loadCertificatePdfArtifact: async () => Buffer.from("%PDF-1.4 mock"),
  storeCertificatePdfArtifact: vi.fn(),
}));

import {
  issueGoogleWalletPass,
  planAppleWalletPassDownload,
  planAppleWalletPassIssue,
} from "../../../backend/apps/api/src/server/certificates/certificate-wallet.service";
import {
  getCertificateDownload,
  getPublicCredentialDownload,
  verifyCredentialPublic,
} from "../../../backend/apps/api/src/server/certificates/certificate.service";
import { getPublicOpenBadgeCredential } from "../../../backend/apps/api/src/server/certificates/open-badge.service";

const tx = {} as never;
const ids = {
  tenantId: "018f0000-0000-7000-8000-000000000001",
  requestId: "req_no_longer_valid",
};
const ctx = { ...ids, actorMembershipId: "018f0000-0000-7000-8000-000000000003" };
const certificateId = "018f0000-0000-7000-8000-000000000010";
const credentialId = "cred_test";

function certificateWith(status: string) {
  mocks.certificate.mockResolvedValue({
    id: certificateId,
    tenant_id: ids.tenantId,
    template_id: "018f0000-0000-7000-8000-000000000002",
    membership_id: ctx.actorMembershipId,
    credential_id: credentialId,
    status,
    issued_at: new Date("2026-01-01T00:00:00.000Z"),
    expires_at: null,
    r2_object_key: "tenant/certificate.render/cert/certificate.pdf",
    design_snapshot_json: null,
    recipient_name: "Ada",
    course_title: "Trading 101",
    serial_number: null,
    vc_json: { id: "stored-badge" },
  });
}

const publicDownload = () => getPublicCredentialDownload({ tx, ...ids, credentialId });
const openBadge = () =>
  getPublicOpenBadgeCredential({
    tx,
    ...ids,
    credentialId,
    verificationUrl: "https://academy.example.test/verify/cred_test",
  });
const verify = () =>
  verifyCredentialPublic({
    tx,
    ...ids,
    credentialId,
    req: new Request("https://academy.example.test/verify"),
  });

const refused = { status: 409, message: "This certificate is no longer valid." };

beforeEach(() => {
  vi.stubEnv("CERTIFICATE_WALLETS", "true");
  mocks.roleGrant.mockResolvedValue(null);
  mocks.walletPass.mockResolvedValue({ pass_object_key: "stored.pkpass", status: "active" });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a certificate that no longer stands", () => {
  it.each(["revoked", "suspended", "expired"])(
    "is not handed out to the public or to wallets when %s",
    async (status) => {
      certificateWith(status);
      await expect(publicDownload()).rejects.toMatchObject(refused);
      await expect(openBadge()).rejects.toMatchObject(refused);
      await expect(issueGoogleWalletPass(tx, ctx, certificateId)).rejects.toMatchObject(refused);
      await expect(planAppleWalletPassIssue(tx, ctx, certificateId)).rejects.toMatchObject(refused);
      // A pass made while the certificate still stood is held back as well.
      await expect(planAppleWalletPassDownload(tx, ctx, certificateId)).rejects.toMatchObject(
        refused,
      );
    },
  );

  it.each(["revoked", "suspended", "expired"])(
    "still shows its status publicly, without a download link, when %s",
    async (status) => {
      certificateWith(status);
      const { data } = await verify();
      expect(data.status).toBe(status);
      expect(data.downloadUrl).toBeUndefined();
    },
  );

  it.each(["revoked", "suspended"])(
    "can't be downloaded by its learner when %s, but can by an admin",
    async (status) => {
      certificateWith(status);
      await expect(getCertificateDownload(tx, ctx, certificateId)).rejects.toMatchObject(refused);

      mocks.roleGrant.mockResolvedValue({ roleKeys: ["admin"] });
      const download = await getCertificateDownload(tx, ctx, certificateId);
      expect(download.contentType).toBe("application/pdf");
    },
  );

  it("stays the learner's own record once expired", async () => {
    certificateWith("expired");
    const download = await getCertificateDownload(tx, ctx, certificateId);
    expect(download.contentType).toBe("application/pdf");
  });
});

describe("a certificate that stands", () => {
  it("is still handed out everywhere", async () => {
    certificateWith("issued");
    expect((await publicDownload()).contentType).toBe("application/pdf");
    expect(await openBadge()).toEqual({ id: "stored-badge" });
    expect((await verify()).data.downloadUrl).toContain(`/${credentialId}/download`);
    expect((await planAppleWalletPassDownload(tx, ctx, certificateId)).kind).toBe("stored");
    expect((await issueGoogleWalletPass(tx, ctx, certificateId)).data.platform).toBe("google");
  });
});
