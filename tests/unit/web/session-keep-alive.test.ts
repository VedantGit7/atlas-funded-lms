import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("../../../frontend/apps/web/src/lib/client-api", () => ({ clientApi: { post } }));

const HOUR = 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 13);
let stored: Map<string, string>;

async function freshModule() {
  vi.resetModules();
  return import("../../../frontend/apps/web/src/components/providers/SessionKeepAlive");
}

beforeEach(() => {
  post.mockReset().mockResolvedValue({ data: { ok: true } });
  stored = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    },
  });
});

describe("staying signed in from the browser", () => {
  it("asks at most once in half a day, across page loads", async () => {
    await (await freshModule()).extendSessionIfDue(START);
    await (await freshModule()).extendSessionIfDue(START + 11 * HOUR);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]?.[0]).toBe("/api/v1/public/auth/session/extend");

    await (await freshModule()).extendSessionIfDue(START + 12 * HOUR);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("tries again on the next visit after a failure", async () => {
    const { extendSessionIfDue } = await freshModule();
    post.mockRejectedValueOnce(new Error("offline"));
    await expect(extendSessionIfDue(START)).resolves.toBeUndefined();
    await extendSessionIfDue(START + 1000);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("works where storage is blocked, and ignores a time in the future", async () => {
    stored.set("atlas.session.extended-at", String(START + 900 * HOUR));
    const { extendSessionIfDue } = await freshModule();
    await extendSessionIfDue(START);
    expect(post).toHaveBeenCalledTimes(1);

    vi.stubGlobal("window", {
      get localStorage(): never {
        throw new Error("SecurityError");
      },
    });
    const blocked = await freshModule();
    await blocked.extendSessionIfDue(START);
    await blocked.extendSessionIfDue(START + HOUR);
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe("the sign-in and sign-up pages", () => {
  const source = (path: string) =>
    readFileSync(resolve("frontend/apps/web/src/app/(auth)", path), "utf8");

  it("name their Google button for what it does, and keep people signed in by default", () => {
    const login = source("login/_components/LoginForm.tsx");
    expect(login).toContain("Sign in with {provider.label}");
    expect(login).toContain("const [rememberMe, setRememberMe] = useState(true);");
    // Before the email form, so a phone shows it without scrolling.
    expect(login.indexOf("Sign in with {provider.label}")).toBeLessThan(
      login.indexOf('aria-labelledby="login-title"'),
    );

    const signup = source("signup/_components/SignupForm.tsx");
    expect(signup).toContain("Sign up with {provider.label}");
    expect(signup).toContain('params.set("remember", "1");');
  });
});
