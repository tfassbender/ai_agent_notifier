# Troubleshooting

Planned checks, extended with real findings during implementation. Follow the path from the PC to the watch and stop
at the first part that fails.

## No notification arrives

1. **Watch settings:** are notifications and the event ("done" or "question") switched on in the app? Has the app
   permission to show notifications? Is "do not disturb" or a sleep mode active?
2. **PC settings:** is the event commented out in the settings file?
3. **Hook:** does it run? `claude --debug` shows hook activity. "Done" only comes after about 60 seconds without input.
4. **Script:** run `node plugin/notify.mjs send done` and check `.ai-agent-notifier/notify.log` in the user profile.
5. **Relay:** run `npx wrangler tail` in `worker/` and trigger a notification. Does the request appear?
6. **Firebase:** does the relay log an error from FCM? See below.
7. **Connection of the watch:** it needs the phone nearby over Bluetooth, or Wi-Fi.

## Errors

| Error | Meaning | What to do |
|---|---|---|
| 401 from the relay | PC secret unknown, e.g. the watch was unpaired | Pair again |
| 429 from the relay | Too many requests | Wait |
| 1027 | Daily request limit of the free plan reached | Wait until midnight UTC, look for the cause |
| 1102 | CPU limit exceeded | Check that the Firebase login is reused |
| FCM 401 or 403 | Service account key invalid or missing its role | See [firebase_setup.md](firebase_setup.md) |
| FCM 404 `UNREGISTERED` | App was uninstalled or its installation ID is outdated | Open the app, pair again if needed |

## Notifications arrive late

Compare a push with the watch in use and one after 30 minutes asleep. If only the second is late, check the watch's
battery settings for the app.

Turn wireless debugging off and check that the phone is connected over Bluetooth. In the delivery test, pushes took up
to 167 seconds around the use of wireless debugging, and at most 2 seconds without it.
