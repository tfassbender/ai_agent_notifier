// Everything the user owns is in one folder in the user profile, so updates of the plugin never touch it.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_LOG_BYTES = 100_000;

export const DEFAULT_SETTINGS = {
  events: ["done", "question"],
  show: ["agent", "project", "message"],
  doneAfterSeconds: 60,
};

const SETTINGS_FILE = `// Settings of AI Agent Notifier. Comment a line out to turn it off.
export default {
  // When to notify
  events: [
    "done",       // the agent finished and is waiting for you
    "question",   // the agent needs a permission or an answer
  ],
  // What a notification contains. Everything listed here passes through the relay and Google's push service.
  show: [
    "agent",      // e.g. Claude Code
    "project",    // name of the project folder, at the start of the message
    "message",    // e.g. "Claude needs your permission"
    // "answer",  // start of Claude's answer or question; can contain code or other project details
  ],
  // "done" is only sent if you have not written anything for this long.
  doneAfterSeconds: 60,
};
`;

/** @param {string} [dir] */
export function userFiles(dir = process.env.AI_AGENT_NOTIFIER_HOME || join(homedir(), ".ai-agent-notifier")) {
  const pairing = join(dir, "pc.json");
  const settings = join(dir, "settings.mjs");
  const log = join(dir, "notify.log");

  return {
    paths: { pairing, settings, log },

    /** The relay's address and this PC's secret, or undefined if not paired. */
    readPairing() {
      return existsSync(pairing) ? JSON.parse(readFileSync(pairing, "utf8")) : undefined;
    },

    writePairing(value) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(pairing, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    },

    /** Creates the settings file on first use. Throws if the user's file is broken. */
    async readSettings() {
      if (!existsSync(settings)) {
        mkdirSync(dir, { recursive: true });
        // "wx" never overwrites, even if two hooks run at the same time.
        try {
          writeFileSync(settings, SETTINGS_FILE, { flag: "wx" });
        } catch (error) {
          if (error.code !== "EEXIST") throw error;
        }
        return DEFAULT_SETTINGS;
      }
      const { default: value } = await import(pathToFileURL(settings).href);
      for (const name of ["events", "show"]) {
        if (!Array.isArray(value?.[name])) throw new Error(`"${name}" must be a list`);
      }
      return value;
    },

    /** Missing in older settings files. Broken settings are reported when sending. */
    async doneDelaySeconds() {
      const settings = await this.readSettings().catch(() => DEFAULT_SETTINGS);
      const seconds = settings.doneAfterSeconds;
      return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds, 3600) : DEFAULT_SETTINGS.doneAfterSeconds;
    },

    /** Small files with which the hook calls of one session tell each other what is going on. */
    sessionState(sessionId) {
      const folder = join(dir, "sessions");
      const path = (name) => join(folder, `${String(sessionId).replace(/[^\w-]/g, "_")}.${name}`);
      return {
        read: (name) => (existsSync(path(name)) ? readFileSync(path(name), "utf8") : undefined),
        write(name, value) {
          mkdirSync(folder, { recursive: true });
          writeFileSync(path(name), value, { mode: 0o600 });
        },
        remove: (name) => rmSync(path(name), { force: true }),
      };
    },

    /** Never pass texts of a notification: the log is not meant to contain project details. */
    log(line) {
      try {
        mkdirSync(dir, { recursive: true });
        if (existsSync(log) && statSync(log).size > MAX_LOG_BYTES) writeFileSync(log, "");
        appendFileSync(log, `${new Date().toISOString()} ${line}\n`);
      } catch {
        // Nothing more to do: a failing log must not disturb the agent either.
      }
    },
  };
}
