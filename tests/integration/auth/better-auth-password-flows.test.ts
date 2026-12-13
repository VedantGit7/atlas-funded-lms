import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { removeBetterAuthTestRows } from "../../helpers/better-auth-cleanup";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeAuthPrismaForTests } from "@atlas/db/auth-client";
import { withGlobalDb } from "@atlas/db/global-db";
import {
  changePasswordWithBetterAuth,
  completeSignup,
  forgetPrincipalSessions,
  extendSessionWithBetterAuth,
  getAtlasAuth,
  loginWithPassword,
  requestMagicLinkWithBetterAuth,
  requestPasswordResetWithBetterAuth,
  requestSignup,
  requireBetterAuthUser,
  resendSignupVerification,
  resetPasswordWithBetterAuth,
  setAtlasAuthForTests,
  signOutWithBetterAuth,
  type AuthEmail,
} from "@atlas/auth";
import { signUpThroughEmailedLink, signupLinkToken } from "../../helpers/better-auth-signup";
import { authRequestContext } from "@atlas/auth/better-auth-flows";
import { requireSessionUser, resolveSessionPrincipal } from "@atlas/api/session-user";

/**
 * Launch plan task 3.2 against Postgres: the
 * password flows the routes call, end to end through Better Auth and our
 * tables. Emails are captured, not sent; their tokens drive the next step.
 */

const suite = process.env.DATABASE_URL ? describe : describe.skip;

const HOST = "academy.localhost.test";
const PASSWORD = "a-long-test-password";
const NEW_PASSWORD = "another-long-password";
const emailPrefix = "ba-flow-";
const freshEmail = () => `${emailPrefix}${randomUUID().slice(0, 12)}@example.test`;

const perStatement = {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T> {
    return withGlobalDb((db) => db.$queryRaw<T>(query, ...values));
  },
};

let owner: Client;
const savedEnv: Record<string, string | undefined> = {};

function request(cookie?: string): Request {
  const headers = new Headers({ host: HOST, "user-agent": "vitest" });
  if (cookie) headers.set("cookie", cookie);
  return new Request(`http://${HOST}/api/v1/public/auth/test`, { method: "POST", headers });
}

/** The cookie pairs a response set, ready to send back, minus any it cleared. */
function cookieHeader(setCookies: string[]): string {
  return setCookies
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter((pair) => pair && !pair.endsWith("="))
    .join("; ");
}

function tokenOf(emails: AuthEmail[] | undefined, kind: AuthEmail["kind"]): string {
  const email = emails?.find((candidate) => candidate.kind === kind);
  if (!email) throw new Error(`no ${kind} email`);
  return email.token;
}

async function signUpAndVerify(email: string): Promise<{ cookie: string; principalId: string }> {
  const { setCookies } = await signUpThroughEmailedLink({
    db: perStatement,
    email,
    password: PASSWORD,
    req: () => request(),
  });
  return { cookie: cookieHeader(setCookies), principalId: await principalIdOf(email) };
}

/**
 * An account made before its owner proved the address, the way sign-up worked
 * before the 5.3 security review: unverified, with a password someone chose.
 */
async function unprovenAccount(email: string, password: string): Promise<string> {
  const id = randomUUID();
  await owner.query(
    `insert into auth_principals (id, email, email_normalized, email_verified, global_status, updated_at)
     values ($1, $2, $2, false, 'active', now())`,
    [id, email],
  );
  const context = await getAtlasAuth().$context;
  await context.internalAdapter.linkAccount({
    userId: id,
    providerId: "credential",
    accountId: id,
    password: await context.password.hash(password),
  });
  return id;
}

/** The session-safe identity carries no id, so tests read it from the table. */
async function principalIdOf(email: string): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    "select id::text from auth_principals where email_normalized = $1",
    [email],
  );
  if (!rows[0]) throw new Error("no principal");
  return rows[0].id;
}

suite("Better Auth password flows", () => {
  beforeAll(async () => {
    owner = new Client({ connectionString: process.env.DATABASE_URL });
    await owner.connect();
    for (const key of ["BETTER_AUTH_SECRET"]) savedEnv[key] = process.env[key];
    process.env["BETTER_AUTH_SECRET"] = randomBytes(32).toString("base64url");
  });

  beforeEach(() => {
    // A fresh instance and session cache for each test.
    setAtlasAuthForTests(undefined);
  });

  afterAll(async () => {
    await removeBetterAuthTestRows(owner, emailPrefix);
    await owner.end();
    // Restore the environment the suite started with.
    Object.assign(process.env, savedEnv);
    if (savedEnv["BETTER_AUTH_SECRET"] === undefined) delete process.env["BETTER_AUTH_SECRET"];
    setAtlasAuthForTests(undefined);
    await closeAuthPrismaForTests();
  });

  it("signs up from the emailed link, where the password is chosen, and signs the person in", async () => {
    const email = freshEmail();
    const signup = await requestSignup({ input: { email, displayName: "Test Learner" } });
    expect(signup.status).toBe("verification_required");
    expect(signup.emails).toEqual([
      { kind: "complete-signup", email, token: expect.any(String) as string },
    ]);
    // Nothing exists until the link is opened (security review 5.3, finding 1).
    const before = await owner.query("select 1 from auth_principals where email_normalized = $1", [
      email,
    ]);
    expect(before.rowCount).toBe(0);
    const token = tokenOf(signup.emails, "complete-signup");
    const stored = await owner.query<{ identifier: string }>(
      "select identifier from auth_verifications where value like $1",
      [`%${email}%`],
    );
    // Only the token's hash is stored.
    expect(stored.rows.map((row) => row.identifier)).toEqual([
      expect.stringMatching(/^signup:[0-9a-f]{64}$/),
    ]);
    expect(stored.rows[0]?.identifier).not.toContain(token);

    const verified = await completeSignup({
      db: perStatement,
      input: { token, password: PASSWORD },
      req: request(),
    });
    expect(verified.status).toBe("signed_in");
    expect(verified.identity.email).toBe(email);
    if (!("setCookies" in verified.session)) throw new Error("expected Better Auth cookies");
    const cookie = cookieHeader(verified.session.setCookies);
    expect(cookie).toMatch(/^atlas_session=/);

    const user = await requireSessionUser(request(cookie));
    expect(user).toMatchObject({
      email,
      emailConfirmed: true,
      mfaEnabled: false,
      sessionAssuranceLevel: "aal1",
    });
    const principal = await resolveSessionPrincipal({ db: perStatement, user });
    expect(principal.id).toBe(await principalIdOf(email));
  });

  it("answers a sign-up for a registered address the same way, and tells its owner", async () => {
    const email = freshEmail();
    await signUpAndVerify(email);

    const again = await requestSignup({ input: { email, displayName: "Someone Else" } });
    expect(again).toEqual({
      status: "verification_required",
      emails: [{ kind: "account-exists", email, token: "" }],
    });
    // Its password is untouched.
    await expect(
      loginWithPassword({ db: perStatement, input: { email, password: PASSWORD }, req: request() }),
    ).resolves.toMatchObject({ status: "signed_in" });
  });

  it("uses a sign-up link once", async () => {
    const email = freshEmail();
    const signup = await requestSignup({ input: { email, displayName: "Once" } });
    const token = signupLinkToken(signup.emails);
    await completeSignup({
      db: perStatement,
      input: { token, password: PASSWORD },
      req: request(),
    });

    await expect(
      completeSignup({
        db: perStatement,
        input: { token, password: NEW_PASSWORD },
        req: request(),
      }),
    ).rejects.toMatchObject({ code: "AUTH_REQUIRED", status: 401 });
    await expect(
      completeSignup({
        db: perStatement,
        input: { token: "a-token-nobody-was-sent-0000000000", password: PASSWORD },
        req: request(),
      }),
    ).rejects.toMatchObject({ code: "AUTH_REQUIRED", status: 401 });
  });

  // Security review 5.3, finding 1: a password set before the address was
  // proven must not outlive the owner proving it.
  it("drops every login method an unproven account had when its owner finishes signing up", async () => {
    const email = freshEmail();
    const id = await unprovenAccount(email, "the-attackers-password");

    // A sign-in link isn't offered to it; the owner is sent the sign-up link.
    expect(
      (await requestMagicLinkWithBetterAuth({ ctx: authRequestContext(request()), email })).emails,
    ).toEqual([]);
    const resent = await resendSignupVerification({ email });
    expect(resent.emails.map((sent) => sent.kind)).toEqual(["complete-signup"]);

    await completeSignup({
      db: perStatement,
      input: { token: signupLinkToken(resent.emails), password: PASSWORD },
      req: request(),
    });
    expect(await principalIdOf(email)).toBe(id);
    await expect(
      loginWithPassword({
        db: perStatement,
        input: { email, password: "the-attackers-password" },
        req: request(),
      }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      loginWithPassword({ db: perStatement, input: { email, password: PASSWORD }, req: request() }),
    ).resolves.toMatchObject({ status: "signed_in" });
    const { rows } = await owner.query<{ n: number }>(
      "select count(*)::int as n from auth_accounts where user_id = $1",
      [id],
    );
    expect(rows[0]?.n).toBe(1);
  });

  it("lets Better Auth create no account whose address is unproven", async () => {
    const email = freshEmail();
    await expect(
      getAtlasAuth().api.signUpEmail({
        body: { email, password: PASSWORD, name: "Direct" },
        headers: new Headers({ host: HOST }),
      }),
    ).rejects.toBeDefined();
    const { rowCount } = await owner.query(
      "select 1 from auth_principals where email_normalized = $1",
      [email],
    );
    expect(rowCount).toBe(0);
  });

  it("signs in with the password, and refuses a wrong one", async () => {
    const email = freshEmail();
    await signUpAndVerify(email);

    const signedIn = await loginWithPassword({
      db: perStatement,
      input: { email, password: PASSWORD, rememberMe: true },
      req: request(),
    });
    expect(signedIn.identity.email).toBe(email);
    if (!("setCookies" in signedIn.session)) throw new Error("expected Better Auth cookies");
    expect(signedIn.session.setCookies.join("\n")).toMatch(/atlas_session=.+Max-Age=2592000/);

    await expect(
      loginWithPassword({
        db: perStatement,
        input: { email, password: "not-the-password" },
        req: request(),
      }),
    ).rejects.toMatchObject({ status: 401 });
  });

  describe("staying signed in", () => {
    const daysLeft = async (principalId: string) => {
      const { rows } = await owner.query<{ days: number }>(
        `select (extract(epoch from max(expires_at) - now()) / 86400)::float as days
           from auth_sessions where user_id = $1`,
        [principalId],
      );
      return rows[0]?.days ?? 0;
    };
    const signIn = async (email: string, rememberMe: boolean) => {
      await owner.query(
        "delete from auth_sessions where user_id = (select id from auth_principals where email_normalized = $1)",
        [email],
      );
      const { session } = await loginWithPassword({
        db: perStatement,
        input: { email, password: PASSWORD, rememberMe },
        req: request(),
      });
      return session.setCookies
        .map((cookie) => cookie.split(";")[0] ?? "")
        .filter((pair) => pair && !pair.endsWith("="))
        .join("; ");
    };
    const age = (principalId: string, days: number) =>
      owner.query(
        "update auth_sessions set expires_at = expires_at - make_interval(days => $2) where user_id = $1",
        [principalId, days],
      );
    const extend = (cookie?: string) =>
      extendSessionWithBetterAuth({ ctx: authRequestContext(request(cookie)) });

    it("gives a remembered session in use its 30 days again, with the same cookie value", async () => {
      const email = freshEmail();
      const { principalId } = await signUpAndVerify(email);
      const cookie = await signIn(email, true);
      await age(principalId, 25);
      expect(await daysLeft(principalId)).toBeLessThan(6);

      const { setCookies } = await extend(cookie);

      expect(setCookies).toHaveLength(1);
      expect(setCookies[0]).toMatch(/^atlas_session=.+Max-Age=2592000/);
      expect(setCookies[0]?.split(";")[0]).toBe(cookie);
      expect(await daysLeft(principalId)).toBeGreaterThan(29);
    });

    it("writes nothing for a session extended within the last day", async () => {
      const email = freshEmail();
      await signUpAndVerify(email);
      expect(await extend(await signIn(email, true))).toEqual({ setCookies: [] });
    });

    it("leaves a session that isn't to be remembered alone", async () => {
      const email = freshEmail();
      const { principalId } = await signUpAndVerify(email);
      const cookie = await signIn(email, false);
      expect(await daysLeft(principalId)).toBeLessThanOrEqual(1);

      expect(await extend(cookie)).toEqual({ setCookies: [] });
      expect(await daysLeft(principalId)).toBeLessThanOrEqual(1);
    });

    it("revives nothing, and clears nothing, for an expired session or none", async () => {
      const email = freshEmail();
      const { principalId } = await signUpAndVerify(email);
      const cookie = await signIn(email, true);
      await age(principalId, 31);

      expect(await extend(cookie)).toEqual({ setCookies: [] });
      expect(await extend()).toEqual({ setCookies: [] });
    });
  });

  it("claims an unclaimed placeholder when its owner signs up and verifies", async () => {
    const email = freshEmail();
    const placeholderId = randomUUID();
    await owner.query(
      `insert into auth_principals (id, email, email_normalized, global_status, updated_at)
       values ($1, $2, $2, 'unclaimed', now())`,
      [placeholderId, email],
    );

    const { principalId } = await signUpAndVerify(email);
    expect(principalId).toBe(placeholderId);
    const { rows } = await owner.query(
      "select global_status, email_verified from auth_principals where id = $1",
      [placeholderId],
    );
    expect(rows[0]).toEqual({ global_status: "active", email_verified: true });
  });

  it("resets a forgotten password from the emailed token and ends every session", async () => {
    const email = freshEmail();
    const { cookie, principalId } = await signUpAndVerify(email);

    const { emails } = await requestPasswordResetWithBetterAuth({
      ctx: authRequestContext(request()),
      email,
    });
    const reset = await resetPasswordWithBetterAuth({
      ctx: authRequestContext(request()),
      token: tokenOf(emails, "reset-password"),
      password: NEW_PASSWORD,
    });
    expect(reset).toEqual({ principalId, email });

    setAtlasAuthForTests(undefined);
    await expect(requireBetterAuthUser(request(cookie))).rejects.toMatchObject({ status: 401 });
    await expect(
      loginWithPassword({
        db: perStatement,
        input: { email, password: NEW_PASSWORD },
        req: request(),
      }),
    ).resolves.toMatchObject({ status: "signed_in" });

    // The token works once.
    await expect(
      resetPasswordWithBetterAuth({
        ctx: authRequestContext(request()),
        token: tokenOf(emails, "reset-password"),
        password: "yet-another-password",
      }),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("gives an account with no login method its first password through a reset", async () => {
    // How a fresh environment's first platform operator gets a password, and
    // how an account that signed in with Supabase gets one back (launch plan
    // 3.8; docs/runbooks/platform-operator-access.md).
    const email = freshEmail();
    const principalId = randomUUID();
    await owner.query(
      `insert into auth_principals (id, email, email_normalized, email_verified, global_status, updated_at)
       values ($1, $2, $2, true, 'active', now())`,
      [principalId, email],
    );

    const { emails } = await requestPasswordResetWithBetterAuth({
      ctx: authRequestContext(request()),
      email,
    });
    await expect(
      resetPasswordWithBetterAuth({
        ctx: authRequestContext(request()),
        token: tokenOf(emails, "reset-password"),
        password: NEW_PASSWORD,
      }),
    ).resolves.toEqual({ principalId, email });
    await expect(
      loginWithPassword({
        db: perStatement,
        input: { email, password: NEW_PASSWORD },
        req: request(),
      }),
    ).resolves.toMatchObject({ status: "signed_in" });
  });

  it("sends no reset email for an unknown address, and answers the same", async () => {
    const { emails } = await requestPasswordResetWithBetterAuth({
      ctx: authRequestContext(request()),
      email: freshEmail(),
    });
    expect(emails).toEqual([]);
  });

  it("changes the password, keeps this session and ends the others", async () => {
    const email = freshEmail();
    const { cookie: here } = await signUpAndVerify(email);
    const elsewhere = await loginWithPassword({
      db: perStatement,
      input: { email, password: PASSWORD },
      req: request(),
    });
    if (!("setCookies" in elsewhere.session)) throw new Error("expected Better Auth cookies");
    const other = cookieHeader(elsewhere.session.setCookies);

    await changePasswordWithBetterAuth({
      ctx: authRequestContext(request(here)),
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });

    setAtlasAuthForTests(undefined);
    await expect(requireBetterAuthUser(request(here))).resolves.toMatchObject({ email });
    await expect(requireBetterAuthUser(request(other))).rejects.toMatchObject({ status: 401 });

    await expect(
      changePasswordWithBetterAuth({
        ctx: authRequestContext(request(here)),
        currentPassword: "not-the-password",
        newPassword: "yet-another-password",
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  // Security review 5.3, finding 3: the session cache remembered Better
  // Auth's answer under whichever session cookie came first, so a cookie
  // planted beside the real one could later stand in for it.
  it("never lets a planted session cookie stand in for the real one", async () => {
    const email = freshEmail();
    const { cookie } = await signUpAndVerify(email);
    const planted = "atlas_session=planted-token.planted-signature";

    // Whichever of the two Better Auth reads, the answer is remembered only
    // under the cookie it actually checked.
    await requireBetterAuthUser(request(`${planted}; ${cookie}`)).catch(() => null);
    await expect(requireBetterAuthUser(request(planted))).rejects.toMatchObject({
      code: "AUTH_REQUIRED",
    });
    await expect(requireBetterAuthUser(request(cookie))).resolves.toMatchObject({ email });
  });

  it("signs out by deleting the session", async () => {
    const { cookie, principalId } = await signUpAndVerify(freshEmail());
    await signOutWithBetterAuth({ ctx: authRequestContext(request(cookie)) });

    await expect(requireBetterAuthUser(request(cookie))).rejects.toMatchObject({ status: 401 });
    const { rows } = await owner.query(
      "select count(*)::int as n from auth_sessions where user_id = $1",
      [principalId],
    );
    expect(rows[0].n).toBe(0);
  });

  // Staging, 17 November 2026: a session ended elsewhere went on working
  // from the cache for up to a minute. Forgetting a principal clears every
  // cached session of it, in this process and (through the cluster
  // supervisor) the others.
  it("stops answering from the cache for a principal whose sessions were ended", async () => {
    const { cookie, principalId } = await signUpAndVerify(freshEmail());
    await requireBetterAuthUser(request(cookie));
    // Ended in the database, as another process would end it.
    await owner.query("delete from auth_sessions where user_id = $1", [principalId]);
    await expect(requireBetterAuthUser(request(cookie))).resolves.toMatchObject({
      principalId,
    });

    forgetPrincipalSessions(principalId);
    await expect(requireBetterAuthUser(request(cookie))).rejects.toMatchObject({ status: 401 });
  });

  it("ends the other sessions everywhere when the password changes", async () => {
    const email = freshEmail();
    const { cookie: first } = await signUpAndVerify(email);
    const second = await loginWithPassword({
      db: perStatement,
      input: { email, password: PASSWORD },
      req: request(),
    });
    if (!("setCookies" in second.session)) throw new Error("expected Better Auth cookies");
    const other = cookieHeader(second.session.setCookies);
    await requireBetterAuthUser(request(other));

    await changePasswordWithBetterAuth({
      ctx: authRequestContext(request(first)),
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    await expect(requireBetterAuthUser(request(other))).rejects.toMatchObject({ status: 401 });
    await expect(requireBetterAuthUser(request(first))).resolves.toMatchObject({ email });
  });

  it("refuses a disabled principal's existing session on the next request", async () => {
    const { cookie, principalId } = await signUpAndVerify(freshEmail());
    const user = await requireSessionUser(request(cookie));
    await owner.query("update auth_principals set global_status = 'disabled' where id = $1", [
      principalId,
    ]);

    await expect(resolveSessionPrincipal({ db: perStatement, user })).rejects.toMatchObject({
      code: "ACCOUNT_DISABLED",
    });
  });
});
