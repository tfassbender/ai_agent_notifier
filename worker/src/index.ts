import { sendPush } from "./firebase";
import { hash, newCode, newSecret, normalizeCode } from "./secrets";

const CODE_LIFETIME_MS = 10 * 60_000;
const UNPAIRED_LIFETIME_MS = 24 * 60 * 60_000;
/** FCM allows about 4 KB per message. */
const MAX_BODY_BYTES = 3000;
const EVENTS = ["done", "question"];
const OPTIONAL_TEXTS = ["agent", "project", "message", "answer"];

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type Handler = (request: Request, env: Env) => Promise<Response>;

const routes: Record<string, Handler> = {
  "GET /": async () => new Response("AI Agent Notifier relay\n"),
  "POST /register": register,
  "GET /register": registration,
  "DELETE /register": unregister,
  "POST /code": renewCode,
  "PUT /fid": replaceFid,
  "POST /pair": pair,
  "POST /notify": notify,
};

export default {
  async fetch(request, env): Promise<Response> {
    const handler = routes[`${request.method} ${new URL(request.url).pathname}`];
    try {
      if (!handler) throw new HttpError(404, "not found");
      return await handler(request, env);
    } catch (error) {
      if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
      console.error(error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
      return Response.json({ error: "internal error" }, { status: 500 });
    }
  },

  async scheduled(_controller, env): Promise<void> {
    await cleanUp(env, Date.now());
  },
} satisfies ExportedHandler<Env>;

// --- Watch -----------------------------------------------------------------------------------------

async function register(request: Request, env: Env): Promise<Response> {
  await limitByIp(request, env, "register");
  const fid = installationId(await readJson(request));
  const secret = newSecret();
  const watch = await env.DB.prepare(
    "INSERT INTO watches (secret_hash, fid, created_at) VALUES (?, ?, ?) RETURNING id",
  )
    .bind(await hash(secret), fid, Date.now())
    .first<{ id: number }>();
  return Response.json({ secret, ...(await createCode(env, watch!.id)) }, { status: 201 });
}

/** Lets the watch see when a PC was paired. */
async function registration(request: Request, env: Env): Promise<Response> {
  const watchId = await authenticateWatch(request, env);
  const pcs = await env.DB.prepare("SELECT count(*) AS count FROM pcs WHERE watch_id = ?")
    .bind(watchId)
    .first<{ count: number }>();
  return Response.json({ pcs: pcs!.count });
}

async function renewCode(request: Request, env: Env): Promise<Response> {
  return Response.json(await createCode(env, await authenticateWatch(request, env)));
}

async function replaceFid(request: Request, env: Env): Promise<Response> {
  const watchId = await authenticateWatch(request, env);
  const fid = installationId(await readJson(request));
  await env.DB.prepare("UPDATE watches SET fid = ? WHERE id = ?").bind(fid, watchId).run();
  return new Response(null, { status: 204 });
}

async function unregister(request: Request, env: Env): Promise<Response> {
  await deleteWatch(env, await authenticateWatch(request, env));
  return new Response(null, { status: 204 });
}

async function createCode(env: Env, watchId: number): Promise<{ code: string; expiresAt: number }> {
  const code = newCode();
  const expiresAt = Date.now() + CODE_LIFETIME_MS;
  await env.DB.prepare("INSERT OR REPLACE INTO pairing_codes (watch_id, code_hash, expires_at) VALUES (?, ?, ?)")
    .bind(watchId, await hash(code), expiresAt)
    .run();
  return { code, expiresAt };
}

/** Also deletes its PCs and its code (ON DELETE CASCADE). */
async function deleteWatch(env: Env, watchId: number): Promise<void> {
  await env.DB.prepare("DELETE FROM watches WHERE id = ?").bind(watchId).run();
}

// --- PC --------------------------------------------------------------------------------------------

async function pair(request: Request, env: Env): Promise<Response> {
  await limitByIp(request, env, "pair");
  const { code } = await readJson(request);
  if (typeof code !== "string") throw new HttpError(400, "code is missing");
  // Deleting and reading in one statement, so a code can't be used twice at the same time.
  const used = await env.DB.prepare(
    "DELETE FROM pairing_codes WHERE code_hash = ? AND expires_at > ? RETURNING watch_id",
  )
    .bind(await hash(normalizeCode(code)), Date.now())
    .first<{ watch_id: number }>();
  if (!used) throw new HttpError(404, "code is wrong or expired");
  const secret = newSecret();
  await env.DB.prepare("INSERT INTO pcs (watch_id, secret_hash, created_at) VALUES (?, ?, ?)")
    .bind(used.watch_id, await hash(secret), Date.now())
    .run();
  return Response.json({ secret }, { status: 201 });
}

async function notify(request: Request, env: Env): Promise<Response> {
  const secretHash = await bearerHash(request);
  const target = await env.DB.prepare(
    "SELECT pcs.id AS pcId, watches.id AS watchId, fid FROM pcs " +
      "JOIN watches ON watches.id = pcs.watch_id WHERE pcs.secret_hash = ?",
  )
    .bind(secretHash)
    .first<{ pcId: number; watchId: number; fid: string }>();
  if (!target) throw new HttpError(401, "unknown secret");
  await limit(env.DEVICE_LIMITER, `pc:${target.pcId}`);

  const result = await sendPush(env, target.fid, notification(await readJson(request)));
  if (result === "gone") {
    await deleteWatch(env, target.watchId);
    throw new HttpError(410, "the app was removed from the watch, pair again");
  }
  if (result === "failed") throw new HttpError(502, "the push service did not accept the notification");
  return new Response(null, { status: 204 });
}

/** Passes on known fields only. */
function notification(body: Record<string, unknown>): Record<string, string> {
  if (typeof body.event !== "string" || !EVENTS.includes(body.event)) {
    throw new HttpError(400, `event must be one of: ${EVENTS.join(", ")}`);
  }
  const data: Record<string, string> = { event: body.event };
  for (const name of OPTIONAL_TEXTS) {
    const value = body[name];
    if (value === undefined) continue;
    if (typeof value !== "string") throw new HttpError(400, `${name} must be a text`);
    data[name] = value;
  }
  return data;
}

// --- Shared ----------------------------------------------------------------------------------------

async function authenticateWatch(request: Request, env: Env): Promise<number> {
  const watch = await env.DB.prepare("SELECT id FROM watches WHERE secret_hash = ?")
    .bind(await bearerHash(request))
    .first<{ id: number }>();
  if (!watch) throw new HttpError(401, "unknown secret");
  await limit(env.DEVICE_LIMITER, `watch:${watch.id}`);
  return watch.id;
}

async function bearerHash(request: Request): Promise<string> {
  const secret = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!secret) throw new HttpError(401, "secret is missing");
  return hash(secret);
}

async function limitByIp(request: Request, env: Env, action: string): Promise<void> {
  await limit(env.IP_LIMITER, `${action}:${request.headers.get("CF-Connecting-IP") ?? "unknown"}`);
}

async function limit(limiter: RateLimit, key: string): Promise<void> {
  const { success } = await limiter.limit({ key });
  if (!success) throw new HttpError(429, "too many requests");
}

/** The Firebase installation ID identifies the app on one watch. */
function installationId(body: Record<string, unknown>): string {
  if (typeof body.fid !== "string" || !/^[\w-]{20,64}$/.test(body.fid)) {
    throw new HttpError(400, "fid is missing or invalid");
  }
  return body.fid;
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  // Stops reading as soon as the limit is exceeded.
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, `the request may have at most ${MAX_BODY_BYTES} bytes`);
    text += decoder.decode(chunk, { stream: true });
  }
  let body: unknown;
  try {
    body = JSON.parse(text + decoder.decode());
  } catch {
    throw new HttpError(400, "invalid JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "invalid JSON");
  return body as Record<string, unknown>;
}

/** Removes expired codes and watches that were never paired. */
export async function cleanUp(env: Env, now: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM pairing_codes WHERE expires_at <= ?").bind(now),
    env.DB.prepare(
      "DELETE FROM watches WHERE created_at < ? " +
        "AND NOT EXISTS (SELECT 1 FROM pcs WHERE pcs.watch_id = watches.id) " +
        "AND NOT EXISTS (SELECT 1 FROM pairing_codes WHERE pairing_codes.watch_id = watches.id)",
    ).bind(now - UNPAIRED_LIFETIME_MS),
  ]);
}
