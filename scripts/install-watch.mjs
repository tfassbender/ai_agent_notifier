#!/usr/bin/env node
// Installs the app on the watch and sends it the user's own relay and Firebase project.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

const PACKAGE = "com.tfassbender.aiagentnotifier";
const HOME = join(homedir(), ".ai-agent-notifier");
const USAGE = `Usage: node scripts/install-watch.mjs [--apk <file>] [--relay <address>] [options]

  --apk <file>              Install this APK first. Without it, only the settings are sent.
  --relay <address>         https://... Default: the relay this PC is paired with
  --google-services <file>  Default: ~/.ai-agent-notifier/google-services.json
  --adb <file>              Default: from the Android SDK or the PATH
  --device <serial>         Needed if several devices are connected

The watch must be paired with adb already ("adb pair <address>:<port> <code>").`;

function readConfig(relay, googleServices) {
  const pairing = join(HOME, "pc.json");
  const address = relay ?? (existsSync(pairing) ? JSON.parse(readFileSync(pairing, "utf8")).relay : undefined);
  if (!address) throw new Error("The address of the relay is missing: --relay https://...");
  if (!existsSync(googleServices)) throw new Error(`${googleServices} is missing. It comes from your Firebase project.`);
  const { project_info: project, client } = JSON.parse(readFileSync(googleServices, "utf8"));
  const app = client.find((entry) => entry.client_info.android_client_info?.package_name === PACKAGE);
  if (!app) throw new Error(`The Firebase project has no Android app with the package name ${PACKAGE}`);
  return {
    relay: address.replace(/\/+$/, ""),
    projectId: project.project_id,
    appId: app.client_info.mobilesdk_app_id,
    apiKey: app.api_key[0].current_key,
    senderId: project.project_number,
  };
}

function findAdb() {
  const name = process.platform === "win32" ? "adb.exe" : "adb";
  const sdks = [
    process.env.ANDROID_HOME,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Android", "Sdk"),
    join(homedir(), "Library", "Android", "sdk"),
    join(homedir(), "Android", "Sdk"),
  ];
  return sdks.filter(Boolean).map((sdk) => join(sdk, "platform-tools", name)).find(existsSync) ?? name;
}

function connection(adb, wanted) {
  const run = (args, timeout = 10_000) =>
    execFileSync(adb, args, { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"] });
  const online = () =>
    [...run(["devices"]).matchAll(/^(\S+)\tdevice$/gm)].map((match) => match[1]).filter((id) => !wanted || id === wanted);

  /** Watches drop the Wi-Fi often and come back with another port, which mDNS announces. */
  async function connect() {
    for (let attempt = 0; attempt < 15; attempt++) {
      let devices = online();
      if (devices.length === 0 && !wanted) {
        for (const [, address] of run(["mdns", "services"]).matchAll(/_adb-tls-connect\._tcp\S*\s+(\S+:\d+)/g)) {
          try {
            run(["connect", address], 5_000);
          } catch {
            // Announced, but not reachable any more
          }
        }
        devices = online();
      }
      // One watch can be listed twice: by address and by its mDNS name.
      const distinct = devices.filter((id) => !id.includes("._adb-tls-connect"));
      const candidates = distinct.length > 0 ? distinct : devices;
      if (candidates.length > 1) throw new Error(`Several devices, choose one with --device: ${candidates.join(", ")}`);
      if (candidates.length === 1) return candidates[0];
      await sleep(2_000);
    }
    throw new Error("The watch is not connected. Check that wireless debugging is on and the watch is in the Wi-Fi.");
  }

  /** Runs a step again after a lost connection. */
  return async function withWatch(step) {
    for (let attempt = 1; ; attempt++) {
      const device = await connect();
      try {
        return step((...args) => run(["-s", device, ...args], 120_000));
      } catch (error) {
        const reason = `${error.stderr ?? ""}${error.stdout ?? ""}`.trim() || error.message;
        if (attempt === 4 || !/offline|closed|not found|no devices|ETIMEDOUT/i.test(reason)) throw new Error(reason);
        console.log("Connection lost, trying again...");
        try {
          if (/:\d+$/.test(device)) run(["disconnect", device]);
        } catch {
          // Already gone
        }
      }
    }
  };
}

async function main() {
  const text = { type: "string" };
  const { values } = parseArgs({
    options: { apk: text, relay: text, "google-services": text, adb: text, device: text, help: { type: "boolean" } },
  });
  if (values.help) return console.log(USAGE);
  const config = readConfig(values.relay, values["google-services"] ?? join(HOME, "google-services.json"));
  if (values.apk && !existsSync(values.apk)) throw new Error(`${values.apk} does not exist`);
  const withWatch = connection(values.adb ?? findAdb(), values.device);

  if (values.apk) {
    console.log("Installing...");
    await withWatch((adb) => adb("install", "-r", values.apk));
  }
  const encoded = Buffer.from(JSON.stringify(config)).toString("base64url");
  const answer = await withWatch((adb) => {
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP");
    return adb("shell", "am", "start", "-n", `${PACKAGE}/.MainActivity`, "--es", "config", encoded);
  });
  if (/Error/.test(answer)) throw new Error(`The app could not be opened: ${answer.match(/Error.*/)[0]}`);
  console.log(`Settings sent. Confirm "Use this relay?" on the watch: ${new URL(config.relay).host}`);
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
