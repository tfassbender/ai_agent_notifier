#!/usr/bin/env node
import { parseArgs } from "node:util";
import { handleClaudeHook } from "./src/claude.mjs";
import { userFiles } from "./src/files.mjs";
import { buildNotification, EVENTS } from "./src/notification.mjs";
import { notify, pair } from "./src/relay.mjs";

const USAGE = `Usage:
  node notify.mjs pair <code> [--relay <address>]
      Pairs this PC with the watch that shows the code.
  node notify.mjs send <${EVENTS.join("|")}> [--agent <name>] [--project <name>] [--message <text>] [--answer <text>]
      Sends a notification. For scripts and other agents.
  node notify.mjs claude-hook
      Used by the Claude Code plugin; reads the hook's input from stdin.`;

const files = userFiles();

/** Returns a short text about what happened. Throws if it did not work. */
async function send(event, fields) {
  const pairing = files.readPairing();
  if (!pairing) throw new Error("This PC is not paired. Open the app on the watch and enter its code with: pair <code>");
  let body;
  try {
    body = buildNotification(await files.readSettings(), event, fields);
  } catch (error) {
    // Unknown what the user wants to send, so send nothing about the project, but don't stay silent either.
    await notify(pairing, { event, message: "Your settings file on the PC has an error" });
    throw new Error(`${files.paths.settings}: ${error.message}`);
  }
  if (!body) return `Not sent: "${event}" is turned off in ${files.paths.settings}`;
  await notify(pairing, body);
  return "Sent";
}

async function pairCommand(code, relay) {
  if (!code) throw new Error("The code is missing");
  const address = (relay ?? files.readPairing()?.relay)?.replace(/\/+$/, "");
  if (!address) throw new Error("The address of the relay is missing: --relay https://...");
  if (!/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(address)) {
    throw new Error("The address of the relay must start with https://");
  }
  files.writePairing({ relay: address, secret: await pair(address, code) });
  await files.readSettings();
  return `Paired. Settings: ${files.paths.settings}`;
}

async function claudeHook() {
  // Never disturbs Claude Code: no output, always exit code 0. Results and errors are only logged.
  try {
    await handleClaudeHook({
      files,
      send: async (event, fields) => files.log(`${event}: ${await send(event, fields)}`),
    });
  } catch (error) {
    files.log(describe(error));
  }
}

/** fetch hides the actual reason in "cause". */
const describe = (error) => [error.message, error.cause?.code ?? error.cause?.message].filter(Boolean).join(": ");

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "claude-hook") return claudeHook();
  try {
    const text = { type: "string" };
    if (command === "pair") {
      const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { relay: text } });
      console.log(await pairCommand(positionals.join(""), values.relay));
    } else if (command === "send") {
      const options = { agent: text, project: text, message: text, answer: text };
      const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
      if (positionals.length !== 1 || !EVENTS.includes(positionals[0])) throw new Error(USAGE);
      console.log(await send(positionals[0], values));
    } else {
      console.log(USAGE);
      if (command && command !== "--help") process.exitCode = 1;
    }
  } catch (error) {
    console.error(describe(error));
    process.exitCode = 1;
  }
}

await main();
