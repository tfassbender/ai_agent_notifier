# AI Agent Notifier

Notifications on a Wear OS watch when an AI coding agent on your PC is done or needs an answer. Claude Code is
supported first; other agents and scripts can use the same command.

> **Status: works, but is new.** The setup text below has not been tried from start to finish with new accounts yet.
> Open points are in the [implementation plan](doc/implementation_plan.md).

```
agent hook (PC) --> relay (Cloudflare Worker) --> Firebase (FCM) --> Wear OS app
```

## Setup

Everyone runs their own relay and Firebase project; both fit into the free plans. There is no shared server. You need:

- a Wear OS watch (Wear OS 3 or newer)
- a Google account and a Cloudflare account; an own domain at Cloudflare is optional
- [Claude Code](https://claude.com/claude-code) and [Node](https://nodejs.org) 22 or newer

The watch app is a ready-made APK:
**[Download ai-agent-notifier.apk](https://github.com/tfassbender/ai_agent_notifier/releases/latest/download/ai-agent-notifier.apk)**
([all releases](https://github.com/tfassbender/ai_agent_notifier/releases)). It is the same for everyone and contains no
addresses or keys. Your own settings are sent to the app when it is installed, so you don't need to build anything.

**Copy the following text into Claude Code.** Claude then does most of the work and guides you through the rest.

```text
Set up "AI Agent Notifier" for me: https://github.com/tfassbender/ai_agent_notifier
It sends a notification to my Wear OS watch when an AI agent on this PC is done or needs an answer:
Claude Code hook -> my own relay (Cloudflare Worker) -> my own Firebase project (FCM) -> watch app.

How to work with me:
- I may not know Google Cloud, Firebase, Cloudflare or Android. Do everything you can by command. For the rest, give me
  one small step at a time, say exactly where to click, and wait for my answer.
- Before you start, tell me briefly what will be created in which account. Ask before you install software. If a payment
  card or a paid plan is requested, stop and ask me; it should not be needed.
- I sign in myself in my browser. Never ask for passwords. Never print, commit or paste keys and secrets: pass them from
  file to command. Don't change other projects, DNS records or hooks I already have.
- Check first what is already done, so that an interrupted setup can be continued. Verify each step before the next one.

Steps:
1. Clone the repository to a permanent folder that I choose (the plugin runs from there). Read README.md and the files in
   doc/. Check for Node 22 or newer and adb. If adb is missing, the "SDK Platform-Tools" from
   developer.android.com are enough; Android Studio isn't needed.
2. Firebase, see doc/firebase_setup.md. Ask for a personal Google account, because company accounts often block keys.
   With "npx firebase-tools": login, projects:create (the project id must be unique worldwide), apps:create ANDROID with
   the package name com.tfassbender.aiagentnotifier, and apps:sdkconfig ANDROID to save
   ~/.ai-agent-notifier/google-services.json. If creating the project fails, let me create it once at
   console.firebase.google.com.
3. Key for the relay, with the gcloud command line tool: enable fcm.googleapis.com, create the service account
   "relay-sender" with only the role roles/firebasecloudmessaging.admin, and save its JSON key as
   ~/.ai-agent-notifier/service-account.json, outside the repository. Don't use the firebase-adminsdk account. A new role
   can take a few minutes to work. Offer to sign gcloud out afterwards.
4. Relay, see doc/cloudflare_worker.md. Work in worker/: npm install, npx wrangler login. Let me open "Workers & Pages" in
   the Cloudflare dashboard once, otherwise the scheduled cleanup can't be deployed. Ask whether I want to use an own
   domain or the free workers.dev address. Create the D1 database, create wrangler.jsonc from wrangler.example.jsonc,
   apply the migrations with --remote, run the tests, deploy, and set the secret FIREBASE_SERVICE_ACCOUNT from the key
   file. Don't look up a new subdomain before it is deployed: the router may remember for 30 minutes that it didn't exist.
   GET / must answer "AI Agent Notifier relay".
5. Watch app: download the APK, don't build it:
   https://github.com/tfassbender/ai_agent_notifier/releases/latest/download/ai-agent-notifier.apk
6. Connect the watch with adb over Wi-Fi. Guide me: turn on the developer options (tap the software version 7 times), ADB
   debugging and wireless debugging, then "Pair new device", which shows a code, an address and a port for "adb pair".
   The watch often drops the Wi-Fi: put it on the charger and turn off Bluetooth on the phone during the installation.
   Then install the app and send it my settings (the script finds the watch and repeats lost connections):
   node scripts/install-watch.mjs --apk <file> --relay https://<my relay>
   Let me confirm "Use this relay?" on the watch and allow notifications.
7. Afterwards, let me turn debugging off and Bluetooth on again, and wear the watch: with debugging on, notifications can
   be minutes late, and on the charger it may not vibrate.
8. Pair this PC: ask me for the code on the watch, then run
   node plugin/notify.mjs pair <code> --relay https://<my relay>
   Send a test with: node plugin/notify.mjs send question --message "Test"  Ask me whether the watch vibrated.
9. Claude Code plugin: "claude plugin marketplace add <folder of the repository>", then
   "claude plugin install ai-agent-notifier@ai-agent-notifier". It works in new sessions.
10. Tell me how to change the settings on the watch and on the PC, how to pair another PC, and which files I have to keep
    private. If something fails, use doc/troubleshooting.md.
```

### Pairing another PC

Clone the repository there, install the plugin as in step 9, choose **Add a PC** in the app and enter in Claude Code:
`/ai-agent-notifier:pair <code> --relay https://<address of the relay>`

### Other agents and scripts

`plugin/notify.mjs` works without Claude Code:

```
node plugin/notify.mjs pair <code> --relay https://<address of the relay>
node plugin/notify.mjs send done --agent "Backup" --message "Finished without errors"
```

### Updating or building the app

Install a newer APK with `node scripts/install-watch.mjs --apk <file>`; pairing and settings are kept. Without `--apk`,
the script only sends the settings, e.g. after the relay has moved.

To build the app yourself, run `./gradlew :wear:assembleDebug` (needs the Android SDK). An APK signed with another key
can't replace an installed one, so uninstall the app first.

## Settings

- **On the watch:** notifications on or off, and separate switches for "done" and "question".
- **On the PC:** `.ai-agent-notifier/settings.mjs` in the user profile decides what a notification contains. It is
  created on first use and never overwritten. Comment a line out to leave it out:

```js
export default {
  events: [
    "done",       // the agent finished and is waiting for you
    "question",   // the agent needs a permission or an answer
  ],
  show: [
    "agent",      // e.g. Claude Code
    "project",    // name of the project folder, at the start of the message
    "message",    // e.g. "Claude needs your permission"
    // "answer",  // start of Claude's answer or question
  ],
  doneAfterSeconds: 60,   // "done" is only sent if you have not written anything for this long
};
```

## Privacy

Everything listed under `show` passes through the relay and Google's push service. The relay does not store or log
message text. `answer` can contain code or other project details, so it is off by default.

## Documentation

- [Implementation plan](doc/implementation_plan.md)
- [Architecture](doc/architecture.md): endpoints, message format, decisions
- [Firebase setup](doc/firebase_setup.md)
- [Cloudflare Worker](doc/cloudflare_worker.md): what it is, setup, subdomain, operation
- [Troubleshooting](doc/troubleshooting.md)

## License

[MIT](LICENSE)
