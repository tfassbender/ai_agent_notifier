import { env as testEnv } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import relay, { cleanUp } from "../src/index";
import { newCode } from "../src/secrets";

const FID = "cFakeInstallation-ID_1";
const MINUTE = 60_000;

let env: Env;
let publicKey: CryptoKey;
let ip = 0;
/** Requests to Google, answered by the fake below. */
let logins: URLSearchParams[];
let pushes: { url: string; authorization: string | null; message: any }[];
let fcmAnswer: () => Response;

beforeAll(async () => {
  const keys = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  publicKey = keys.publicKey;
  const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", keys.privateKey)) as ArrayBuffer);
  const pem = btoa(String.fromCharCode(...der)).replace(/.{64}/g, "$&\n");
  env = {
    ...testEnv,
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
      project_id: "test-project",
      client_email: "relay@test",
      private_key: `-----BEGIN PRIVATE KEY-----\n${pem}\n-----END PRIVATE KEY-----\n`,
      token_uri: "https://login.test/token",
    }),
  };
});

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM watches").run();
  ip++;
  logins = [];
  pushes = [];
  fcmAnswer = () => Response.json({ name: "sent" });
  vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url === "https://login.test/token") {
      logins.push(new URLSearchParams(await request.text()));
      return Response.json({ access_token: `access-${logins.length}`, expires_in: 3600 });
    }
    pushes.push({
      url: request.url,
      authorization: request.headers.get("Authorization"),
      message: (await request.json<any>()).message,
    });
    return fcmAnswer();
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function call(method: string, path: string, options: { secret?: string; body?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { "CF-Connecting-IP": `test-${ip}` };
  if (options.secret) headers.Authorization = `Bearer ${options.secret}`;
  const body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  return relay.fetch(new Request(`https://relay.test${path}`, { method, headers, body }) as any, env);
}

async function register() {
  const response = await call("POST", "/register", { body: { fid: FID } });
  expect(response.status).toBe(201);
  return response.json<{ secret: string; code: string; expiresAt: number }>();
}

async function pair(code: string) {
  const response = await call("POST", "/pair", { body: { code } });
  expect(response.status).toBe(201);
  return (await response.json<{ secret: string }>()).secret;
}

async function pairedPc() {
  const watch = await register();
  return { watch, pc: await pair(watch.code) };
}

const count = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

describe("pairing", () => {
  it("accepts a code in lower case with a separator", async () => {
    const { code } = await register();
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    await pair(`${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase());
  });

  it("accepts a code only once", async () => {
    const { code } = await register();
    await pair(code);
    expect((await call("POST", "/pair", { body: { code } })).status).toBe(404);
  });

  it("lets only one of several simultaneous attempts use a code", async () => {
    const { code } = await register();
    const all = await Promise.all([1, 2, 3].map(() => call("POST", "/pair", { body: { code } })));
    expect(all.map((response) => response.status).sort()).toEqual([201, 404, 404]);
  });

  it("rejects an expired code", async () => {
    const { code } = await register();
    vi.useFakeTimers({ now: Date.now() + 10 * MINUTE + 1, toFake: ["Date"] });
    expect((await call("POST", "/pair", { body: { code } })).status).toBe(404);
  });

  it("rejects wrong and missing codes", async () => {
    await register();
    expect((await call("POST", "/pair", { body: { code: newCode() } })).status).toBe(404);
    expect((await call("POST", "/pair", { body: {} })).status).toBe(400);
  });

  it("replaces the old code, and several PCs can be paired", async () => {
    const watch = await register();
    const renewed = await (await call("POST", "/code", { secret: watch.secret })).json<{ code: string }>();
    expect((await call("POST", "/pair", { body: { code: watch.code } })).status).toBe(404);
    const first = await pair(renewed.code);
    const next = await (await call("POST", "/code", { secret: watch.secret })).json<{ code: string }>();
    const second = await pair(next.code);
    for (const secret of [first, second]) {
      expect((await call("POST", "/notify", { secret, body: { event: "done" } })).status).toBe(204);
    }
  });

  it("stores secrets and codes only as hashes", async () => {
    const watch = await register();
    const rows = async (table: string) => JSON.stringify((await env.DB.prepare(`SELECT * FROM ${table}`).all()).results);
    expect(await rows("pairing_codes")).not.toContain(watch.code);
    const pc = await pair(watch.code);
    expect(await rows("watches")).not.toContain(watch.secret);
    expect(await rows("pcs")).not.toContain(pc);
  });
});

describe("notify", () => {
  it("sends known fields to the paired watch with high priority", async () => {
    const { pc } = await pairedPc();
    const body = { event: "question", agent: "Claude Code", project: "demo", message: "needs you", extra: "dropped" };
    expect((await call("POST", "/notify", { secret: pc, body })).status).toBe(204);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.url).toBe("https://fcm.googleapis.com/v1/projects/test-project/messages:send");
    expect(pushes[0]!.message).toEqual({
      fid: FID,
      data: { event: "question", agent: "Claude Code", project: "demo", message: "needs you" },
      android: { priority: "HIGH", ttl: "600s" },
    });
  });

  it("signs the Firebase login correctly and reuses it until shortly before it expires", async () => {
    // Later than any login cached by the other tests.
    const start = Date.now() + 120 * MINUTE;
    vi.useFakeTimers({ now: start, toFake: ["Date"] });
    const { pc } = await pairedPc();
    const send = () => call("POST", "/notify", { secret: pc, body: { event: "done" } });
    await send();
    await send();
    expect(logins).toHaveLength(1);
    expect(pushes[1]!.authorization).toBe("Bearer access-1");

    const [header, claims, signature] = logins[0]!.get("assertion")!.split(".");
    const decode = (part: string) => atob(part.replaceAll("-", "+").replaceAll("_", "/"));
    expect(JSON.parse(decode(claims!))).toMatchObject({ iss: "relay@test", aud: "https://login.test/token" });
    expect(
      await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        publicKey,
        Uint8Array.from(decode(signature!), (char) => char.charCodeAt(0)),
        new TextEncoder().encode(`${header}.${claims}`),
      ),
    ).toBe(true);

    vi.setSystemTime(start + 56 * MINUTE);
    await send();
    expect(logins).toHaveLength(2);
  });

  it("rejects unknown secrets, also the watch's own", async () => {
    const { watch } = await pairedPc();
    for (const secret of [undefined, "wrong", watch.secret]) {
      expect((await call("POST", "/notify", { secret, body: { event: "done" } })).status).toBe(401);
    }
    expect(pushes).toHaveLength(0);
  });

  it("rejects invalid content", async () => {
    const { pc } = await pairedPc();
    const status = async (body: unknown) => (await call("POST", "/notify", { secret: pc, body })).status;
    expect(await status({ event: "other" })).toBe(400);
    expect(await status({ event: "done", message: 5 })).toBe(400);
    expect(await status("no json")).toBe(400);
    expect(await status("[]")).toBe(400);
    expect(await status({ event: "done", answer: "x".repeat(3000) })).toBe(413);
    expect(pushes).toHaveLength(0);
  });

  it("deletes a watch that Firebase reports as gone", async () => {
    const { pc } = await pairedPc();
    fcmAnswer = () =>
      Response.json({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
    expect((await call("POST", "/notify", { secret: pc, body: { event: "done" } })).status).toBe(410);
    expect([await count("watches"), await count("pcs")]).toEqual([0, 0]);
  });

  it("keeps the watch after other Firebase errors and does not log the text", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { pc } = await pairedPc();
    fcmAnswer = () => Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 });
    const body = { event: "done", message: "private text" };
    expect((await call("POST", "/notify", { secret: pc, body })).status).toBe(502);
    expect(await count("watches")).toBe(1);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private text|cFakeInstallation/);
  });
});

describe("watch", () => {
  it("replaces its installation ID", async () => {
    const { watch, pc } = await pairedPc();
    const fid = `${FID}-new`;
    expect((await call("PUT", "/fid", { secret: watch.secret, body: { fid } })).status).toBe(204);
    await call("POST", "/notify", { secret: pc, body: { event: "done" } });
    expect(pushes[0]!.message.fid).toBe(fid);
  });

  it("sees how many PCs are paired", async () => {
    const pcs = async (secret: string) =>
      (await (await call("GET", "/register", { secret })).json<{ pcs: number }>()).pcs;
    await pairedPc();
    const watch = await register();
    expect(await pcs(watch.secret)).toBe(0);
    await pair(watch.code);
    expect(await pcs(watch.secret)).toBe(1);
  });

  it("unpairs all PCs when it unregisters", async () => {
    const { watch, pc } = await pairedPc();
    expect((await call("DELETE", "/register", { secret: watch.secret })).status).toBe(204);
    expect((await call("POST", "/notify", { secret: pc, body: { event: "done" } })).status).toBe(401);
    expect(await count("pcs")).toBe(0);
  });

  it("can't be controlled with a PC secret", async () => {
    const { pc } = await pairedPc();
    expect((await call("DELETE", "/register", { secret: pc })).status).toBe(401);
    expect((await call("POST", "/code", { secret: pc })).status).toBe(401);
  });

  it("needs a valid installation ID to register", async () => {
    expect((await call("POST", "/register", { body: { fid: "short" } })).status).toBe(400);
  });
});

describe("limits", () => {
  it("stops too many pairing attempts from one address", async () => {
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await call("POST", "/pair", { body: { code: "WRONG" } })).status);
    expect(statuses).toEqual([...Array(10).fill(404), 429]);
  });

  it("stops too many notifications from one PC", async () => {
    const { pc } = await pairedPc();
    const statuses = [];
    for (let i = 0; i < 21; i++) {
      statuses.push((await call("POST", "/notify", { secret: pc, body: { event: "done" } })).status);
    }
    expect(statuses).toEqual([...Array(20).fill(204), 429]);
  });
});

describe("cleanup", () => {
  it("deletes only watches that were not paired within a day", async () => {
    await pairedPc();
    await register();
    await cleanUp(env, Date.now() + 23 * 60 * MINUTE);
    expect(await count("watches")).toBe(2);
    await cleanUp(env, Date.now() + 25 * 60 * MINUTE);
    expect(await count("watches")).toBe(1);
    expect(await count("pcs")).toBe(1);
  });
});

it("answers unknown addresses with 404", async () => {
  expect((await call("GET", "/")).status).toBe(200);
  expect((await call("GET", "/notify")).status).toBe(404);
});
