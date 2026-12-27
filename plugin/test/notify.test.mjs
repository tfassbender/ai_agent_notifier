import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { buildNotification } from "../src/notification.mjs";
import { DEFAULT_SETTINGS } from "../src/files.mjs";

const SCRIPT = fileURLToPath(new URL("../notify.mjs", import.meta.url));

let home;
let server;
let relay;
let requests;
let answer;

before(async () => {
  server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ path: request.url, secret: request.headers.authorization, body: JSON.parse(body) });
    response.writeHead(answer.status, { "Content-Type": "application/json" });
    response.end(answer.body ? JSON.stringify(answer.body) : undefined);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  relay = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "notifier-test-"));
  requests = [];
  answer = { status: 204 };
});

afterEach(() => rmSync(home, { recursive: true }));

const file = (name) => join(home, name);
const usePairing = (address = relay) =>
  writeFileSync(file("pc.json"), JSON.stringify({ relay: address, secret: "pc-secret" }));
const useSettings = (content) => writeFileSync(file("settings.mjs"), content);

/** Runs the script like a user or Claude Code would. */
async function run(args, input = "") {
  const child = spawn(process.execPath, [SCRIPT, ...args], {
    env: { ...process.env, AI_AGENT_NOTIFIER_HOME: home, CLAUDE_PROJECT_DIR: join(home, "my_project") },
  });
  let output = "";
  child.stdout.on("data", (data) => (output += data));
  child.stderr.on("data", (data) => (output += data));
  child.stdin.end(input);
  const code = await new Promise((resolve) => child.on("close", resolve));
  const result = { code, output, files: {} };
  for (const name of ["pc.json", "settings.mjs", "notify.log"]) {
    if (existsSync(file(name))) result.files[name] = readFileSync(file(name), "utf8");
  }
  return result;
}

const hook = (name, input) =>
  run(["claude-hook"], JSON.stringify({ hook_event_name: name, session_id: "s1", cwd: home, ...input }));
const permission = (input) => hook("Notification", { notification_type: "permission_prompt", message: "Permission?", ...input });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("notification", () => {
  const fields = { agent: "Claude Code", project: "demo", message: "needs you", answer: "private code" };

  it("contains no answer by default", () => {
    assert.deepEqual(buildNotification(DEFAULT_SETTINGS, "done", fields), {
      event: "done",
      agent: "Claude Code",
      message: "demo: needs you",
    });
  });

  it("names the project also without a message, and never if it is turned off", () => {
    const build = (...show) => buildNotification({ events: ["done"], show }, "done", fields);
    assert.deepEqual(build("project"), { event: "done", project: "demo" });
    assert.deepEqual(build("message"), { event: "done", message: "needs you" });
  });

  it("contains only what the user wants", () => {
    assert.deepEqual(buildNotification({ events: ["done"], show: ["answer"] }, "done", fields), {
      event: "done",
      answer: "private code",
    });
    assert.deepEqual(buildNotification({ events: ["done"], show: [] }, "done", fields), { event: "done" });
    assert.equal(buildNotification({ events: ["done"], show: [] }, "question", fields), undefined);
  });

  it("puts texts on one line and leaves out empty ones", () => {
    const body = buildNotification(DEFAULT_SETTINGS, "done", { message: " a\n\n\tb\u0007c ", project: " \n" });
    assert.deepEqual(body, { event: "done", message: "a b c" });
  });

  it("stays below the relay's limit of 3000 bytes, without cutting emojis in half", () => {
    const show = ["agent", "project", "message", "answer"];
    const long = Object.fromEntries(show.map((name) => [name, "😀".repeat(5000)]));
    const body = buildNotification({ events: ["done"], show }, "done", long);
    assert.ok(Buffer.byteLength(JSON.stringify(body)) < 3000);
    assert.match(body.message, /^(😀)+…: (😀)+…$/u);
  });
});

describe("pair", () => {
  it("stores the secret and creates the settings", async () => {
    answer = { status: 201, body: { secret: "new-secret" } };
    const { code, output, files } = await run(["pair", "ABCD-EFGH", "--relay", `${relay}/`]);
    assert.equal(code, 0, output);
    assert.deepEqual(requests, [{ path: "/pair", secret: undefined, body: { code: "ABCD-EFGH" } }]);
    assert.deepEqual(JSON.parse(files["pc.json"]), { relay, secret: "new-secret" });
    assert.match(files["settings.mjs"], /\/\/ "answer"/);
    assert.doesNotMatch(output, /new-secret/);
  });

  it("keeps the old pairing if the code is wrong", async () => {
    usePairing();
    answer = { status: 404, body: { error: "code is wrong or expired" } };
    const { code, output, files } = await run(["pair", "WRONG"]);
    assert.equal(code, 1);
    assert.match(output, /code is wrong or expired/);
    assert.equal(JSON.parse(files["pc.json"]).secret, "pc-secret");
  });

  it("does not send codes without encryption", async () => {
    const { code, output } = await run(["pair", "ABCD-EFGH", "--relay", "http://example.com"]);
    assert.equal(code, 1);
    assert.match(output, /https/);
  });
});

describe("send", () => {
  it("sends with the PC's secret", async () => {
    usePairing();
    const { code, output } = await run(["send", "question", "--agent", "Script", "--message", "Continue?"]);
    assert.equal(code, 0, output);
    assert.deepEqual(requests, [
      { path: "/notify", secret: "Bearer pc-secret", body: { event: "question", agent: "Script", message: "Continue?" } },
    ]);
  });

  it("never overwrites the user's settings", async () => {
    usePairing();
    const own = 'export default { events: ["question"], show: [] };';
    useSettings(own);
    const { output, files } = await run(["send", "done"]);
    assert.match(output, /turned off/);
    assert.equal(files["settings.mjs"], own);
    assert.equal(requests.length, 0);
  });

  it("explains what is missing or wrong", async () => {
    assert.match((await run(["send", "done"])).output, /not paired/);
  });

  it("rejects unknown events", async () => {
    usePairing();
    assert.equal((await run(["send", "other"])).code, 1);
    assert.equal(requests.length, 0);
  });
});

describe("Claude Code: questions", () => {
  beforeEach(() => usePairing());

  it("reports a permission prompt", async () => {
    const { code, output } = await permission();
    assert.deepEqual([code, output], [0, ""]);
    assert.deepEqual(requests[0].body, {
      event: "question",
      agent: "Claude Code",
      message: "my_project: Permission?",
    });
  });

  it("says that it is a question or a plan, and sends the text only if wanted", async () => {
    const question = { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Which color?" }] } };
    await hook("PreToolUse", question);
    await permission();
    useSettings('export default { events: ["question"], show: ["message", "answer"] };');
    await permission();
    await hook("PostToolUse", question);
    await hook("PreToolUse", { tool_name: "ExitPlanMode", tool_input: { plan: "..." } });
    await permission();
    assert.equal(requests[0].body.message, "my_project: Claude has a question for you");
    assert.equal(requests[0].body.answer, undefined);
    assert.equal(requests[1].body.answer, "Which color?");
    assert.deepEqual(requests[2].body, { event: "question", message: "Claude wants you to review its plan" });
  });

  it("forgets a question when it was answered, and keeps sessions apart", async () => {
    const question = { tool_name: "AskUserQuestion", tool_input: {} };
    await hook("PreToolUse", question);
    await permission({ session_id: "s2" });
    await hook("PostToolUse", question);
    await permission();
    assert.deepEqual(requests.map((request) => request.body.message), ["my_project: Permission?", "my_project: Permission?"]);
  });

  it("ignores other notifications", async () => {
    await permission({ notification_type: "idle_prompt" });
    assert.equal(requests.length, 0);
  });
});

describe("Claude Code: done", () => {
  const useDelay = (seconds, show = "") =>
    useSettings(`export default { events: ["done", "question"], show: [${show}], doneAfterSeconds: ${seconds} };`);

  beforeEach(() => usePairing());

  it("reports it after the delay, with the answer only if wanted", async () => {
    useDelay(0.5, '"message"');
    const start = Date.now();
    await hook("Stop", { last_assistant_message: "All tests pass." });
    assert.ok(Date.now() - start >= 500);
    useDelay(0, '"answer"');
    await hook("Stop", { last_assistant_message: "All tests pass." });
    assert.deepEqual(requests.map((request) => request.body), [
      { event: "done", message: "Claude is waiting for your input" },
      { event: "done", answer: "All tests pass." },
    ]);
  });

  for (const [name, input] of [["UserPromptSubmit"], ["SessionEnd"], ["PreToolUse", { tool_name: "AskUserQuestion" }]]) {
    it(`is canceled by ${name}`, async () => {
      useDelay(1.5);
      const waiting = hook("Stop");
      await pause(700);
      await hook(name, input);
      await waiting;
      assert.equal(requests.length, 0);
    });
  }

  it("is sent only once if Claude finishes again, and per session", async () => {
    useDelay(1.5);
    const first = hook("Stop");
    await pause(700);
    await Promise.all([first, hook("Stop"), hook("Stop", { session_id: "s2" })]);
    assert.equal(requests.length, 2);
  });
});

describe("Claude Code: errors", () => {
  it("are only logged, without the message", async () => {
    usePairing("http://127.0.0.1:1");
    const { code, output, files } = await permission({ message: "private text" });
    assert.deepEqual([code, output], [0, ""]);
    assert.match(files["notify.log"], /fetch failed/);
    assert.doesNotMatch(files["notify.log"], /private text|pc-secret/);
  });

  it("stays quiet without pairing and with invalid input", async () => {
    assert.match((await permission()).files["notify.log"], /not paired/);
    const { code, output } = await run(["claude-hook"], "no json");
    assert.deepEqual([code, output], [0, ""]);
  });

  it("sends no project details if the settings are broken", async () => {
    usePairing();
    useSettings("export default { events: [ ");
    const { code, files } = await permission({ message: "private text" });
    assert.equal(code, 0);
    assert.deepEqual(requests[0].body, { event: "question", message: "Your settings file on the PC has an error" });
    assert.match(files["notify.log"], /settings\.mjs/);
  });
});
