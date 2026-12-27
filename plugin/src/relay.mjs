const TIMEOUT_MS = 10_000;

export class RelayError extends Error {
  constructor(status, message) {
    super(`${message} (${status})`);
    this.status = status;
  }
}

/** Swaps the code shown on the watch for this PC's secret. */
export async function pair(relay, code) {
  const { secret } = await post(`${relay}/pair`, { code });
  return secret;
}

export async function notify({ relay, secret }, body) {
  await post(`${relay}/notify`, body, { Authorization: `Bearer ${secret}` });
}

async function post(url, body, headers = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (response.ok) return text ? JSON.parse(text) : undefined;
  let message = "the relay reported an error";
  try {
    message = JSON.parse(text).error ?? message;
  } catch {
    // Not from the relay itself, e.g. an error page of Cloudflare.
  }
  throw new RelayError(response.status, message);
}
