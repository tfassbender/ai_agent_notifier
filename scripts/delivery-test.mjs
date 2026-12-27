// Delivery test (step 1 of doc/implementation_plan.md). Sends pushes straight to Firebase with the
// service account key. Only for this test: later the relay sends, and the key never leaves it.
//
//   node scripts/delivery-test.mjs token                     fetch the watch's token over adb (once)
//   node scripts/delivery-test.mjs send [done|question] [--after <minutes>]
//   node scripts/delivery-test.mjs report                    compare sent and received pushes over adb
import { execFileSync } from "node:child_process";
import { createSign, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PACKAGE = "com.tfassbender.aiagentnotifier";
const DIR = join(homedir(), ".ai-agent-notifier");
const KEY = join(DIR, "service-account.json");
const TOKEN = join(DIR, "test-token.txt");
const SENT = join(DIR, "test-sent.csv");
const TTL_SECONDS = 600;

function readFromWatch(file) {
  const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
  const bundled = join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
  const adb = existsSync(bundled) ? bundled : "adb";
  return execFileSync(adb, ["exec-out", "run-as", PACKAGE, "cat", `files/${file}`], { encoding: "utf8" }).trim();
}

async function post(url, options) {
  const response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(15_000), ...options });
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status} ${JSON.stringify(body.error)}`);
  return body;
}

async function accessToken(key) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: key.token_uri,
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
  const body = await post(key.token_uri, {
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  return body.access_token;
}

async function send(event) {
  const key = JSON.parse(readFileSync(KEY, "utf8"));
  const token = readFileSync(TOKEN, "utf8").trim();
  const access = await accessToken(key);
  const id = randomUUID().slice(0, 8);
  const sentAt = Date.now();
  const time = new Date(sentAt).toLocaleTimeString();
  await post(`https://fcm.googleapis.com/v1/projects/${key.project_id}/messages:send`, {
    headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        data: { id, event, project: "delivery test", message: `sent at ${time}` },
        android: { priority: "HIGH", ttl: `${TTL_SECONDS}s` },
      },
    }),
  });
  appendFileSync(SENT, `${id},${sentAt}\n`);
  console.log(`Sent "${event}" (${id}) at ${time}`);
}

function report() {
  const rows = (text) => text.split(/\r?\n/).filter(Boolean).map((line) => line.split(","));
  const received = new Map(rows(readFromWatch("received.csv")).map(([id, ...rest]) => [id, rest.map(Number)]));
  console.table(
    rows(readFileSync(SENT, "utf8")).map(([id, sentAt]) => {
      const arrival = received.get(id);
      return {
        id,
        sent: new Date(Number(sentAt)).toLocaleString(),
        // Depends on the clocks of PC and watch agreeing.
        "delay (s)": arrival ? ((arrival[0] - sentAt) / 1000).toFixed(1) : "NOT RECEIVED",
        priority: arrival ? (arrival[2] === 1 ? "high" : "lowered") : "",
      };
    }),
  );
}

const [command, ...args] = process.argv.slice(2);
if (command === "token") {
  const token = readFromWatch("token.txt");
  if (!token) throw new Error("No token yet. Open the app on the watch and wait for \"Ready\".");
  writeFileSync(TOKEN, token);
  console.log(`Token saved to ${TOKEN}`);
} else if (command === "send") {
  const event = args[0] === "question" ? "question" : "done";
  const after = args.includes("--after") ? Number(args[args.indexOf("--after") + 1]) : 0;
  if (!(after >= 0)) throw new Error("--after needs a number of minutes");
  if (after) console.log(`Sending in ${after} minutes. Keep this window open and the PC awake.`);
  await new Promise((resolve) => setTimeout(resolve, after * 60_000));
  await send(event);
} else if (command === "report") {
  report();
} else {
  console.log("Usage: node scripts/delivery-test.mjs token | send [done|question] [--after <minutes>] | report");
}
