---
name: pair
description: Pair this PC with the AI Agent Notifier app on the user's watch
argument-hint: <code> [--relay <address>]
disable-model-invocation: true
---

The user wants to pair this PC with their watch. Their input: `$ARGUMENTS`

1. The input must contain a code like `ABCD-EFGH`, which the app on the watch shows. If it is missing, ask for it and stop.
2. Run `node "${CLAUDE_PLUGIN_ROOT}/notify.mjs" pair <code>`, with `--relay <address>` only if the user gave an address.
3. If it worked, run `node "${CLAUDE_PLUGIN_ROOT}/notify.mjs" send done --agent "Claude Code" --message "Paired"` as a test.
4. Tell the user the result and where the settings file is. Never show the content of `pc.json`: it contains the secret.
