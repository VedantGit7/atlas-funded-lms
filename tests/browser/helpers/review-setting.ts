import { randomUUID } from "node:crypto";
import { expect, type Browser } from "@playwright/test";
import { loginWithCredentials } from "./auth";
import { requiredCredential } from "./env";

const SETTINGS_PATH = "/api/v1/courses/publish-settings";

/**
 * Publish puts a course live straight away unless the academy reviews
 * courses first (D11, off by default). Journeys that exercise the review
 * queue switch it on as the admin for their run and put it back afterwards,
 * so the rest of the suite still sees the default.
 */
export async function withReviewBeforePublishing<T>(
  browser: Browser,
  baseURL: string | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const adminContext = await browser.newContext({ baseURL });
  try {
    const admin = await adminContext.newPage();
    await loginWithCredentials(
      admin,
      requiredCredential("E2E_ADMIN_EMAIL"),
      requiredCredential("E2E_ADMIN_PASSWORD"),
    );
    const current = await admin.request.get(SETTINGS_PATH);
    expect(current.status()).toBe(200);
    const { data: before } = (await current.json()) as {
      data: { reviewBeforePublishing: boolean };
    };
    const put = async (reviewBeforePublishing: boolean) => {
      const response = await admin.request.put(SETTINGS_PATH, {
        data: { reviewBeforePublishing },
        headers: { "idempotency-key": randomUUID() },
      });
      expect(response.status()).toBe(200);
    };
    await put(true);
    try {
      return await run();
    } finally {
      if (!before.reviewBeforePublishing) await put(false);
    }
  } finally {
    await adminContext.close();
  }
}
