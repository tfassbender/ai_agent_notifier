# AI Agent Notifier

Notifications on a Wear OS watch when an AI coding agent on your PC is done or needs an answer. Claude Code is
supported first; other agents and scripts can use the same command.

> **Status: planned, nothing is implemented yet.** The documentation describes the intended design and is
> corrected as each part is built. See the [implementation plan](doc/implementation_plan.md).

```
agent hook (PC) --> relay (Cloudflare Worker) --> Firebase (FCM) --> Wear OS app
```

## Setup for users (planned)

1. Install the app on the watch. It shows a short pairing code.
2. Install the plugin on the PC and enter the code once.

No Firebase account, server or key files are needed. Several PCs can be paired with one watch.

## Settings

- **On the watch:** notifications on or off, and separate switches for "done" and "question".
- **On the PC:** a small settings file decides what a notification contains. Comment a line out to leave it out:

```js
export default {
  events: [
    "done",       // the agent finished and is waiting for you
    "question",   // the agent needs a permission or an answer
  ],
  show: [
    "agent",      // Claude Code
    "project",    // name of the project folder
    "message",    // e.g. "needs your permission to use Bash"
    // "answer",  // start of the last answer
  ],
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
