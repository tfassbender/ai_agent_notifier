import { base64Url } from "./secrets";

/** How long Google keeps trying to deliver. Later the alert would be outdated. */
const TTL = "600s";
const RENEW_BEFORE_EXPIRY_MS = 5 * 60_000;

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri: string;
}

export type SendResult = "sent" | "gone" | "failed";

// Survives between requests as long as Cloudflare keeps this instance alive. Saves the costly signing.
let cachedLogin: { account: string; token: string; expiresAt: number } | undefined;

export async function sendPush(env: Env, fcmToken: string, data: Record<string, string>): Promise<SendResult> {
  const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as ServiceAccount;
  const accessToken = await login(account);
  if (!accessToken) return "failed";

  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    // Data only: the app decides itself whether to show it.
    body: JSON.stringify({ message: { token: fcmToken, data, android: { priority: "HIGH", ttl: TTL } } }),
  });
  if (response.ok) {
    await response.body?.cancel();
    return "sent";
  }

  const code = errorCode(await response.json().catch(() => undefined));
  if (response.status === 401) cachedLogin = undefined;
  if (response.status === 404 && code === "UNREGISTERED") return "gone";
  // Never log the message or the token.
  console.error(`FCM error ${response.status} ${code}`);
  return "failed";
}

async function login(account: ServiceAccount): Promise<string | undefined> {
  const now = Date.now();
  if (cachedLogin?.account === account.client_email && cachedLogin.expiresAt - RENEW_BEFORE_EXPIRY_MS > now) {
    return cachedLogin.token;
  }
  const response = await fetch(account.token_uri, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: await signedJwt(account, Math.floor(now / 1000)),
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    console.error(`Firebase login failed: ${response.status}`);
    return undefined;
  }
  const body = await response.json<{ access_token: string; expires_in: number }>();
  cachedLogin = { account: account.client_email, token: body.access_token, expiresAt: now + body.expires_in * 1000 };
  return body.access_token;
}

async function signedJwt(account: ServiceAccount, now: number): Promise<string> {
  const encode = (value: object) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: account.token_uri,
    iat: now,
    exp: now + 3600,
  })}`;
  const der = atob(account.private_key.replace(/-----[^-]+-----|\s/g, ""));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(der, (char) => char.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

function errorCode(body: unknown): string {
  const error = (body as { error?: { status?: string; details?: { errorCode?: string }[] } } | undefined)?.error;
  return error?.details?.find((detail) => detail.errorCode)?.errorCode ?? error?.status ?? "unknown";
}
