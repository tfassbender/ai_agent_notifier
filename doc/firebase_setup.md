# Firebase setup

Done once by everyone who runs a relay. The README has a text that lets Claude Code do most of it by command. Menu names may differ slightly.

## How Firebase is organised

A Firebase **project** belongs to a Google account, and one account can have several. Each **app** is registered
inside a project by its package name. A new app therefore can't use another app's `google-services.json` unchanged.
This app gets its own project so that its key can't reach other apps.

## 1. Create the project

1. Open <https://console.firebase.google.com> and sign in with your existing Google account.
2. Create a project, e.g. `ai-agent-notifier`. Google Analytics is not needed.

## 2. Register the watch app

1. In the project, add an Android app. Wear OS apps count as Android apps.
2. Package name: `com.tfassbender.aiagentnotifier`. It must match the app exactly.
3. Download `google-services.json` to `.ai-agent-notifier` in your user profile. `scripts/install-watch.mjs` sends its
   values to the app; they are not part of the APK.

## 3. Create the key for the relay

Firebase's default key can do far more than send messages, so create a limited one:

1. Open <https://console.cloud.google.com>, select the same project, then **IAM & Admin > Service Accounts**.
2. Create a service account, e.g. `relay-sender`, with only the role **Firebase Cloud Messaging API Admin**.
3. Open it, then **Keys > Add key > Create new key > JSON**.
4. Store the file **outside this repository**. Anyone who has it can send notifications to every user.

A new role can take a few minutes to take effect; until then, sending fails with a permission error. If it keeps
failing, check that the **Firebase Cloud Messaging API** is enabled in the project.

## 4. Give the key to the relay

See "Secrets" in [cloudflare_worker.md](cloudflare_worker.md).

## Replacing the key

Do this immediately if the key may have leaked, for example through a commit. Removing the commit is not enough.

1. Create a new key for the same service account.
2. Store it in the Worker and send a test notification.
3. Delete the old key in the Google Cloud console.

## References

- [Sending with the FCM HTTP v1 API](https://firebase.google.com/docs/cloud-messaging/auth-server)
- [Network access on Wear OS](https://developer.android.com/training/wearables/data/network-access)
