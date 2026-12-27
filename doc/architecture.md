# Architecture

All parts are implemented.

```
 PAIRING (once)
   Watch --POST /register (installation ID)--> Relay --> watch secret + pairing code
   User types the code on the PC
   PC ----POST /pair (code)-----------> Relay --> PC secret

 NOTIFICATION
   Agent hook --> notify script --POST /notify (PC secret)--> Relay --> FCM --> Watch app --> shown or filtered
```

## Parts

| Folder | Content |
|---|---|
| `wear/` | Wear OS app (Kotlin, Compose) |
| `worker/` | Relay (TypeScript, Cloudflare Worker, D1) |
| `plugin/` | `notify` script, settings, Claude Code plugin (Node) |

## Relay endpoints

Secrets are sent as `Authorization: Bearer <secret>`.

| Endpoint | Caller | Purpose |
|---|---|---|
| `POST /register` | Watch, no secret | Stores the Firebase installation ID; returns the watch secret and a pairing code |
| `GET /register` | Watch | Number of paired PCs |
| `POST /code` | Watch | New pairing code, e.g. for another PC |
| `PUT /fid` | Watch | Replaces the installation ID |
| `DELETE /register` | Watch | Deletes the watch and all its PCs |
| `POST /pair` | PC, no secret | Swaps a pairing code for a PC secret |
| `POST /notify` | PC | Sends an event to the paired watch only |

- The relay addresses a watch by its Firebase installation ID; Firebase has deprecated registration tokens.
- While the watch shows a code, it asks every 5 seconds whether a PC was paired.
- Pairing codes work once and expire after 10 minutes.
- Secrets are random and stored only as hashes.
- Limits per minute: 10 registrations and 10 pairing attempts per IP address, 20 requests per PC or watch.
  Cloudflare counts approximately and per location.
- Watches that were never paired are deleted after a day.

## Message format

Body of `POST /notify`. Only `event` is required; the PC leaves out whatever the user switched off.

```json
{
  "event": "question",
  "agent": "Claude Code",
  "project": "my_project",
  "message": "needs your permission to use Bash",
  "answer": "..."
}
```

- `event` is `done` or `question`.
- The app shows `project` in the title. The `notify` script puts it at the start of `message` instead, if both are sent,
  because the title is cut off on small watches.
- Texts are shortened on the PC, and the relay enforces a maximum size. FCM allows about 4 KB per message.
- The relay sends a data-only FCM message with high priority and a short lifetime, so the app can filter it and
  outdated alerts are dropped.

## Claude Code events

| Hook | Matcher | Effect |
|---|---|---|
| `Stop` | | Sends `done` after a delay (60 seconds), unless it is canceled |
| `UserPromptSubmit`, `SessionEnd` | | Cancels `done` |
| `Notification` | `permission_prompt` (after about 6 seconds), `elicitation_dialog` | Sends `question` |
| `PreToolUse`, `PostToolUse` | `AskUserQuestion`, `ExitPlanMode` | Remembers that a question or plan is open, because Claude Code reports both with the text of a permission |

Claude Code's `idle_prompt` would fit `done`, but it did not arrive in a test with version 2.1.358, neither here nor in
another hook. The calls share small files in `.ai-agent-notifier/sessions`.

The hook runs in the background and always succeeds. If the settings file is broken, only a hint about that is sent.

## Decisions

**A relay instead of sending from the PC.** Sending through FCM needs the project's private key. If it shipped with
the script, any user could extract it and send notifications to everyone. The relay also lets several
PCs share one key without having it.

**Everyone runs their own relay.** A shared one would have to pay for and answer for all users. The repository contains
no address; the README has a text with which Claude Code does the setup.

**Cloudflare Worker instead of an own server.** Nothing to maintain, and it doesn't depend on a home server. The
address is stored on the watch and the PCs. An own subdomain can later point to another relay without changing them.

**Own Firebase project.** The relay's key then can't reach any other app.

**No phone app.** Google recommends FCM directly to the watch. Near the phone, the watch generally uses the phone's
connection over Bluetooth, otherwise Wi-Fi. If delivery proves unreliable in step 1, this is reconsidered.

**One APK for everyone.** The app gets the relay's address and the Firebase values at runtime, so the published APK
contains neither. `scripts/install-watch.mjs` passes them over adb as an extra of the start intent. Any app on the watch
could send such an intent, so the user has to confirm the address on the watch.

**Filtering on the watch.** Switches take effect immediately, even offline.

**Settings separate from the script.** Updates to the script never overwrite the user's choices.

## Where secrets live

| Item | Secret? | Place |
|---|---|---|
| Firebase service account key | **Yes**, can send to all users | Cloudflare secret; local copy outside the repository |
| PC secret | Yes, can send to one watch | User profile on the PC |
| Watch secret | Yes | App storage on the watch |
| Release signing key | **Yes**, app updates need it | Outside the repository, with a backup |
| `google-services.json` | No, identifies the project | User profile on the PC; sent to the app during installation |
| Relay address, database id | No | Gitignored `wrangler.jsonc`; example file committed. The app gets the address during installation |
