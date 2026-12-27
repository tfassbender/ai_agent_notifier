# Cloudflare Worker

Done once by everyone who runs a relay. The README has a text that lets Claude Code do most of it.

## What is a Worker?

A function that Cloudflare runs whenever its URL is called: a request comes in, a response goes out. It is
comparable to a few REST endpoints without a server to maintain.

- It keeps nothing reliably between calls. Permanent data goes into **D1**, Cloudflare's SQL database (SQLite).
- **Wrangler** is the command line tool to run, configure and deploy it.
- `wrangler.jsonc` is the configuration: name, database, address, scheduled jobs.

## Free plan

Checked on 2026-12-27:

| Limit | Value |
|---|---|
| Requests | 100,000 per day, reset at midnight UTC |
| CPU time per request | 10 ms; waiting for Firebase or the database doesn't count |
| D1 | 5 million rows read and 100,000 written per day; 500 MB per database |
| Secrets and variables | 64 per Worker, 5 KB each |
| Scheduled jobs | 5 per account |

- Above the daily request limit, calls fail with error 1027. Above the CPU limit, they fail with error 1102.
- The limits apply to the whole account.
- The built-in rate limiter could be deployed on a free account. It only counts approximately and per location.

## First setup

Needs Node and a Cloudflare account. Open **Workers & Pages** in the dashboard once: this creates the account's
`workers.dev` subdomain, without which the scheduled cleanup can't be deployed. Then run in `worker/`:

```
npm install
npx wrangler login
npx wrangler d1 create ai-agent-notifier
```

1. Copy `wrangler.example.jsonc` to `wrangler.jsonc` (gitignored).
2. Enter the database id printed by the last command.
3. Create the tables: `npx wrangler d1 migrations apply ai-agent-notifier --remote`

## Secrets

```
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
```

Paste the content of the key file from [firebase_setup.md](firebase_setup.md) when asked. The value is stored in
Cloudflare and can't be read back. For local runs, put it in `.dev.vars` (gitignored). Never put it in
`wrangler.jsonc`.

## Connecting the subdomain

The domain must already be managed by Cloudflare in the same account.

1. Choose a **new** name, e.g. `notifier.example.com`. In the dashboard under the domain's **DNS** settings, check
   that no record with this name exists. An existing CNAME record blocks the setup.
2. Enter it in `wrangler.jsonc`:

   ```jsonc
   "routes": [{ "pattern": "notifier.example.com", "custom_domain": true }]
   ```

3. Run `npx wrangler deploy`. Cloudflare creates the DNS record and the certificate itself. Don't add them by hand.
4. Open the address in a browser. The certificate may take a few minutes. If the name was looked up before it existed,
   the local network may not find it for a while.

Other subdomains and existing servers on the domain are not affected.

### Without an own domain

Remove `routes` from `wrangler.jsonc` and set `"workers_dev": true`. The relay is then available at
`https://ai-agent-notifier.<your subdomain>.workers.dev`, which `npx wrangler deploy` prints.

## Everyday commands

| Task | Command |
|---|---|
| Run locally | `npx wrangler dev` |
| Deploy | `npx wrangler deploy` |
| Watch live logs | `npx wrangler tail` |
| List versions | `npx wrangler deployments list` |
| Go back to the previous version | `npx wrangler rollback` |
| Query the database | `npx wrangler d1 execute ai-agent-notifier --remote --command "SELECT ..."` |

A rollback only affects the code, not the database.

## References

- [Limits](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 pricing and limits](https://developers.cloudflare.com/d1/platform/pricing/)
- [Custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
- [Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
