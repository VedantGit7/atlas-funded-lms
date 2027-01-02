import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Learner notices by WhatsApp (competitor plan #16, #18): fill-in fields in
 * templates, the learner's opt-in, and the sender's checks before it sends.
 */

const dbState = vi.hoisted(() => ({
  connection: { status: "CONNECTED", provider_mode: "mock" } as Record<string, unknown> | null,
  optInPhone: "919876543210" as string | null,
  inbox: [] as Array<{ body: string }>,
}));

vi.mock("@atlas/db", () => ({
  withTenantTx: async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      $queryRaw: () => Promise.resolve(dbState.optInPhone ? [{ phone: dbState.optInPhone }] : []),
    }),
}));

vi.mock("../../../backend/apps/api/src/server/whatsapp/whatsapp.repository", () => ({
  whatsappRepository: {
    getConnection: () => Promise.resolve(dbState.connection),
    upsertConversation: () => Promise.resolve("conversation-1"),
    insertInboxMessage: (_tx: unknown, args: { body: string }) => {
      dbState.inbox.push({ body: args.body });
      return Promise.resolve("message-1");
    },
  },
}));

vi.mock("../../../backend/apps/api/src/server/whatsapp/whatsapp.service", () => ({
  resolveCredentials: () => null,
}));

const {
  createWhatsappTemplateBodySchema,
  fillWhatsappTemplate,
  whatsappFieldValues,
  whatsappTemplateFieldCount,
  whatsappTemplateFieldNumbers,
} = await import("../../../backend/apps/api/src/server/whatsapp/whatsapp.schemas");
const { updateWhatsappOptInBodySchema, whatsappPhoneSchema, WHATSAPP_NOTICE_KEYS } =
  await import("../../../backend/apps/api/src/server/whatsapp/whatsapp-notices.schemas");
const { WHATSAPP_NOTICE_REQUESTED_EVENT } =
  await import("../../../backend/apps/api/src/server/whatsapp/whatsapp-notices.events");
const { handleWhatsappNoticeOutboxEvent } =
  await import("../../../backend/apps/api/src/server/whatsapp/whatsapp-notices.worker");
const { getWhatsappProvider, setWhatsappProviderForTests } =
  await import("../../../backend/apps/api/src/server/whatsapp/whatsapp.provider");
const { APPROVED_EVENT_TYPES } = await import("../../../backend/packages/events/src/event-types");

describe("template fill-in fields", () => {
  it("counts fields numbered 1, 2, 3 and refuses gaps", () => {
    expect(whatsappTemplateFieldCount("Hello")).toBe(0);
    expect(whatsappTemplateFieldCount("Hi {{1}}, code {{2}}, again {{1}}")).toBe(2);
    expect(whatsappTemplateFieldCount("Hi {{1}}, code {{3}}")).toBeNull();
    expect(whatsappTemplateFieldNumbers("{{2}} then {{ 1 }}")).toEqual([2, 1]);
  });

  it("fills each field with its value and leaves a missing one as it was", () => {
    expect(fillWhatsappTemplate("Hi {{1}}, code {{2}}", ["Priya", "REWARD-7K"])).toBe(
      "Hi Priya, code REWARD-7K",
    );
    expect(fillWhatsappTemplate("Hi {{1}}, code {{2}}", ["Priya"])).toBe("Hi Priya, code {{2}}");
  });

  it("cleans values the way Meta needs: one line, never empty, within the length limit", () => {
    expect(
      whatsappFieldValues("Hi {{1}}: {{2}}", ["  Priya ", "Line one\n\nline\ttwo     end"]),
    ).toEqual(["Priya", "Line one line two end"]);
    expect(whatsappFieldValues("{{1}}", ["   "])).toEqual(["-"]);
    const [long] = whatsappFieldValues("Note: {{1}}", ["x".repeat(2000)]);
    expect(long?.endsWith("…")).toBe(true);
    const filled = fillWhatsappTemplate("Note: {{1}}", [long ?? ""]);
    expect(filled.length).toBeLessThanOrEqual(1024);
    const parts = whatsappFieldValues("{{1}} and {{2}}", ["a".repeat(900), "b".repeat(900)]);
    expect(fillWhatsappTemplate("{{1}} and {{2}}", parts).length).toBeLessThanOrEqual(1024);
  });

  it("needs one example per field, for Meta's review", () => {
    const base = { name: "reward_code", category: "UTILITY", body: "Hi {{1}}, code {{2}}" };
    expect(createWhatsappTemplateBodySchema.safeParse(base).success).toBe(false);
    expect(
      createWhatsappTemplateBodySchema.safeParse({ ...base, bodyExamples: ["Priya", "R-1"] })
        .success,
    ).toBe(true);
    expect(
      createWhatsappTemplateBodySchema.safeParse({ ...base, body: "Hi {{1}} {{3}}" }).success,
    ).toBe(false);
  });
});

describe("learner opt-in", () => {
  it("keeps only the digits of a number with its country code", () => {
    expect(whatsappPhoneSchema.parse("+91 98765-43210")).toBe("919876543210");
    expect(whatsappPhoneSchema.parse("0044 (20) 7946 0958")).toBe("442079460958");
    expect(whatsappPhoneSchema.safeParse("98765").success).toBe(false);
  });

  it("needs the learner to tick the agreement", () => {
    expect(
      updateWhatsappOptInBodySchema.safeParse({ optedIn: true, phone: "+919876543210" }).success,
    ).toBe(false);
    expect(
      updateWhatsappOptInBodySchema.safeParse({
        optedIn: true,
        phone: "+919876543210",
        agreed: true,
      }).success,
    ).toBe(true);
    expect(updateWhatsappOptInBodySchema.safeParse({ optedIn: false }).success).toBe(true);
  });

  it("covers the seat and reward code notices", () => {
    expect(WHATSAPP_NOTICE_KEYS).toContain("learning.batch_seat");
    expect(WHATSAPP_NOTICE_KEYS).toContain("learning.reward_coupon");
  });
});

describe("the WhatsApp notice sender", () => {
  const sent: Array<{ toPhone: string; bodyParams?: readonly string[] }> = [];

  function event(overrides: Record<string, unknown> = {}) {
    return {
      id: "event-1",
      eventType: WHATSAPP_NOTICE_REQUESTED_EVENT,
      tenantId: "4b99519f-e384-4b1b-908c-37dae3499b82",
      requestId: "req_test",
      idempotencyKey: "whatsapp.notice:test",
      attempt: 1,
      payload: {
        noticeKey: "learning.reward_coupon",
        membershipId: "dad58aa3-01a0-4045-977b-59fed257de89",
        phone: "919876543210",
        learnerName: "Priya Shah",
        templateId: "13d88ae8-2900-4669-8914-08c1158ac161",
        templateName: "reward_code_notice",
        language: "en",
        params: ["Priya", "REWARD-7K", "20% off"],
        text: "Hi Priya, your code is REWARD-7K for 20% off.",
        requestedAt: new Date().toISOString(),
        ...overrides,
      },
    };
  }

  beforeEach(() => {
    sent.length = 0;
    dbState.inbox.length = 0;
    dbState.connection = { status: "CONNECTED", provider_mode: "mock" };
    dbState.optInPhone = "919876543210";
    setWhatsappProviderForTests({
      mode: "mock",
      isConfigured: () => true,
      submitTemplate: () =>
        Promise.resolve({ status: "APPROVED", metaTemplateId: null, rejectionReason: null }),
      sendTemplate: (_credentials, input) => {
        sent.push({ toPhone: input.toPhone, bodyParams: input.bodyParams });
        return Promise.resolve({ metaMessageId: "mock_msg_1" });
      },
      sendFreeform: () => Promise.resolve({ metaMessageId: "mock_msg_2" }),
    });
  });

  afterEach(() => {
    setWhatsappProviderForTests(null);
  });

  it("is an approved outbox event", () => {
    expect(APPROVED_EVENT_TYPES.has(WHATSAPP_NOTICE_REQUESTED_EVENT)).toBe(true);
  });

  it("sends with the filled-in values and keeps a copy in the inbox", async () => {
    await handleWhatsappNoticeOutboxEvent(event());
    expect(sent).toEqual([
      { toPhone: "919876543210", bodyParams: ["Priya", "REWARD-7K", "20% off"] },
    ]);
    expect(dbState.inbox).toEqual([{ body: "Hi Priya, your code is REWARD-7K for 20% off." }]);
  });

  it("drops a notice more than a day old instead of sending it late", async () => {
    await handleWhatsappNoticeOutboxEvent(
      event({ requestedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString() }),
    );
    expect(sent).toHaveLength(0);
  });

  it("sends nothing once the learner stopped the messages or changed their number", async () => {
    dbState.optInPhone = null;
    await handleWhatsappNoticeOutboxEvent(event());
    dbState.optInPhone = "447700900123";
    await handleWhatsappNoticeOutboxEvent(event());
    expect(sent).toHaveLength(0);
  });

  it("sends nothing once WhatsApp is disconnected", async () => {
    dbState.connection = { status: "DISCONNECTED", provider_mode: "mock" };
    await handleWhatsappNoticeOutboxEvent(event());
    expect(sent).toHaveLength(0);
  });
});

describe("the Meta sender", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the fill-in values as body parameters", async () => {
    setWhatsappProviderForTests(null);
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const meta = getWhatsappProvider("meta");
    await meta.sendTemplate(
      { accessToken: "test-access-token-value", phoneNumberId: "123", wabaId: "456" },
      {
        toPhone: "919876543210",
        templateName: "reward_code_notice",
        language: "en",
        body: "Hi {{1}}",
        bodyParams: ["Priya"],
        requestId: "req_test",
      },
    );
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    const sentBody = JSON.parse(String(init.body)) as {
      template: { components?: Array<{ type: string; parameters: unknown[] }> };
    };
    expect(sentBody.template.components).toEqual([
      { type: "body", parameters: [{ type: "text", text: "Priya" }] },
    ]);
  });
});
