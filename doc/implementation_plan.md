# Implementation plan

Status: step 0 done. Steps 1-4 not started.

## Decisions

- Name AI Agent Notifier, package `com.tfassbender.aiagentnotifier`.
- One Firebase project for the whole app, used only for this app.
- Watch app only, no phone app. English only.
- Relay: Cloudflare Worker (free plan), TypeScript, D1 database, on an own subdomain. Anyone may pair.
- Public repository, MIT license. All secrets stay out of it.
- Sounds are not part of this project. Claude Code runs several hooks for the same event, so existing sound hooks
  keep working and no multiplexer is needed.
- The user decides what a notification contains, in a settings file separate from the script.
- Monitoring comes later. Only simple limits are built now.

The reasons are in [architecture.md](architecture.md).

## Step 0: project setup

- [x] Git repository, `.gitignore`, license, plan and documentation

## Step 1: delivery test

The main unknown is whether pushes arrive reliably while the watch is asleep. This is tested before anything else.

- [ ] Create the Firebase project ([firebase_setup.md](firebase_setup.md))
- [ ] Create the release signing key outside the repository and back it up
- [ ] Minimal watch app: notification permission, receives a push, shows it, vibrates
- [ ] Local sender script that uses the service account key directly (for this test only)
- [ ] Test on the real watch: in use, asleep for 30+ minutes, on Wi-Fi without the phone, on Bluetooth only

**Done when** alerts reliably arrive within seconds. Otherwise stop and discuss before building more.

## Step 2: relay (`worker/`)

- [ ] Deploy a minimal Worker that signs the Firebase login, and measure its CPU time (free limit: 10 ms)
- [ ] Database tables, endpoints and limits as in [architecture.md](architecture.md)
- [ ] Reuse the Firebase access token until shortly before it expires
- [ ] Daily cleanup of unpaired registrations; delete watches that Firebase reports as gone
- [ ] Tests: expired and reused codes, wrong secrets, limits, dead tokens
- [ ] Connect the subdomain ([cloudflare_worker.md](cloudflare_worker.md))

**Done when** a `curl` call with a paired secret makes the watch vibrate, and the tests pass.

## Step 3: watch app (`wear/`)

- [ ] Kotlin and Compose for Wear OS
- [ ] Pairing screen with code, renewing the code, unpairing
- [ ] Switches: all notifications, "done", "question". Filtering happens on the watch, so it also works offline
- [ ] Report a changed Firebase token to the relay
- [ ] Tests for filtering

**Done when** pairing and all switches work on the real watch.

## Step 4: PC side (`plugin/`)

- [ ] `notify` command in Node without dependencies, usable by any agent or script
- [ ] Pairing command; the secret is stored in the user profile
- [ ] Settings file, created with comments on first use and never overwritten
- [ ] Claude Code plugin: `idle_prompt` sends "done", `permission_prompt` sends "question", both in the background
- [ ] Failures never disturb the agent: short timeout, errors only in a log file
- [ ] Tests for the settings and the message text

**Done when** a real Claude Code session triggers both notifications on the watch.

## Later, if wanted

Monitoring with alerts, a tile, "on for 2 hours", other agents, encrypted content, Play Store release.
