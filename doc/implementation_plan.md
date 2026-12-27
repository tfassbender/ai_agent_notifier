# Implementation plan

Status: steps 0-4 done, except for the open points listed in steps 1 and 4.

## Decisions

- Name AI Agent Notifier, package `com.tfassbender.aiagentnotifier`.
- Everyone runs their own relay and Firebase project. No address is built into the repository. The README contains a text
  that lets Claude Code guide users through the setup.
- The Firebase project is used only for this app.
- Watch app only, no phone app. English only.
- Relay: Cloudflare Worker (free plan), TypeScript, D1 database, on an own subdomain or a
  `workers.dev` address. No accounts: whoever knows the address can register a watch.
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

- [x] Create the Firebase project ([firebase_setup.md](firebase_setup.md))
- [x] Release signing key, shared with other apps and stored outside the repository
- [x] Minimal watch app: notification permission, receives a push, shows it, vibrates
- [x] Local sender script that uses the service account key directly (for this test only,
  removed in step 3)
- [x] Test in the Wear OS emulator, also with simulated deep sleep
- [x] Test on the real watch (Galaxy Watch 9, Wear OS 7) in everyday use, phone connected over Bluetooth
- [ ] Not tested: Wi-Fi without the phone, and lying untouched for 30+ minutes

Result (2026-12-27): with Bluetooth on and debugging off, 4 of 4 pushes, 15 minutes apart, arrived within 2 seconds.
Before that, around the use of wireless debugging, 3 of 4 pushes took 27 to 167 seconds. Probable cause, not proven:
the watch was switching between Wi-Fi and Bluetooth or had no connection.

**Done when** alerts reliably arrive within seconds. Otherwise stop and discuss before building more.

## Step 2: relay (`worker/`)

- [x] Deploy the Worker and measure its CPU time (free limit: 10 ms): 5 ms for one `POST /notify`, at most 6 ms for the
  other requests measured
- [x] Database tables, endpoints and limits as in [architecture.md](architecture.md)
- [x] Reuse the Firebase access token until shortly before it expires
- [x] Daily cleanup of unpaired registrations; delete watches that Firebase reports as gone
- [x] Tests: expired and reused codes, wrong secrets, limits, dead tokens
- [x] Connect the subdomain ([cloudflare_worker.md](cloudflare_worker.md))

**Done when** a `curl` call with a paired secret makes the watch vibrate, and the tests pass.

## Step 3: watch app (`wear/`)

- [x] Kotlin and Compose for Wear OS
- [x] Pairing screen with code, renewing the code, unpairing
- [x] Switches: all notifications, "done", "question". Filtering happens on the watch, so it also works offline
- [x] Report a changed Firebase installation ID to the relay
- [x] Tests for filtering
- [x] Test on the real watch: pairing, both events, and "question" switched off. The other switches were tested in the
  emulator

**Done when** pairing and all switches work on the real watch.

## Step 4: PC side (`plugin/`)

- [x] `notify` command in Node without dependencies, usable by any agent or script
- [x] Pairing command; the secret is stored in the user profile
- [x] Settings file, created with comments on first use and never overwritten
- [x] Claude Code plugin: sends "done" 60 seconds after Claude has finished and "question" for permissions,
  questions and plans, in the background
- [x] Failures never disturb the agent: short timeout, errors only in a log file
- [x] Tests for the settings and the message text
- [x] Test in a real Claude Code session: permission, question with choices, done
- [ ] Not tested: plan approval in a real session, and the README's setup text with new accounts

**Done when** a real Claude Code session triggers both notifications on the watch.

## Later, if wanted

Monitoring with alerts, a tile, "on for 2 hours", other agents, encrypted content, Play Store release.

## Release

1. Set the version in `wear/build.gradle.kts` and `plugin/.claude-plugin/plugin.json`.
2. Run all tests, then `./gradlew :wear:assembleRelease`. Signing needs `signing/keystore.properties`.
3. Test the APK on a watch.
4. Create the tag and the GitHub release, with the APK attached as `ai-agent-notifier.apk`. The README links to that name.
