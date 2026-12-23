<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/images/dark/customermates.svg">
    <source media="(prefers-color-scheme: light)" srcset="public/images/light/customermates.svg">
    <img src="public/images/light/customermates.svg" height="64" alt="Customermates">
  </picture>
</p>

<p align="center">Follow up on every client conversation. The source-available CRM with LinkedIn and email beside every client, replies drafted by Mate or your own AI agent through MCP, and a self-hostable Community Edition.</p>

<p align="center">
  <a href="https://customermates.com">Website</a> |
  <a href="https://demo.customermates.com/en/w/small-business/dashboard">Demo</a> |
  <a href="https://customermates.com/auth/signup?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=readme">Free trial</a> |
  <a href="#-self-hosting">Self-host</a> |
  <a href="#-let-claude-chatgpt-or-your-own-agent-work-in-it">Connect your AI</a> |
  <a href="https://customermates.com/docs">Documentation</a> |
  <a href="#product-film">Film</a>
</p>


<p align="center">
  <a href="#product-film"><img src=".github/media/customermates-film.webp" alt="Customermates: every client conversation in one place. Follow up on every one." width="1200"></a>
</p>

<p align="center"><sub>The film shows the Cloud edition: the inbox, connected accounts and Mate are Cloud features. The self-hosted Community Edition runs the CRM, REST API, webhooks and the MCP server.</sub></p>

Customermates helps small teams follow up on every client conversation. On Cloud, from the Pro plan, LinkedIn, email, WhatsApp, Instagram, Telegram and Messenger sit beside each client. Mate or your own AI agent through MCP drafts the reply and the next step; you review, edit and send. Underneath is a full CRM for contacts, organizations, deals, services and tasks, with API access, webhooks, n8n automation and MCP.

It is built for founder-led service businesses of about one to ten people who sell through LinkedIn and email: agencies, consultants, freelancers and the people who build their go-to-market with AI agents.

You can use the managed cloud version or run Customermates yourself in your own infrastructure with Docker Compose. To look around first, open the [demo](https://demo.customermates.com/en/w/small-business/dashboard): a read-only sample workspace, no sign-up.

## 🚀 Getting Started

There are two ways to start using Customermates:

| Option | Description |
| --- | --- |
| **[Cloud](https://customermates.com/auth/signup?utm_source=github&utm_medium=referral&utm_campaign=readme)** | Fastest way to get started. Managed by Customermates, with the inbox and Mate. The trial of the Pro plan is free and needs no credit card. |
| **[Self-Hosting](https://customermates.com/docs/self-hosting)** | Run Customermates on your own server with Docker Compose and PostgreSQL. |

Docs entry points:

- [CRM Overview](https://customermates.com/docs)
- [Self-Hosting (install, manage, cloud vs self-host)](https://customermates.com/docs/self-hosting)
- [Connect your AI (Claude, ChatGPT)](https://customermates.com/docs/connect-custom-connector)
- [Webhooks](https://customermates.com/docs/webhooks)
- [Licence](https://customermates.com/docs/licence), [Licence FAQ](https://customermates.com/docs/licence-faq) and [Compare editions](https://customermates.com/docs/compare-editions)

## 🤖 Let Claude, ChatGPT or your own agent work in it

Your AI finds, creates and updates the same contacts, deals and tasks as you, with the permissions of the person who connected it. It works through the MCP server that is part of Customermates, on every plan including Free and in the self-hosted edition.

| Client | How to connect |
| --- | --- |
| **[Claude](https://customermates.com/docs/connect-custom-connector#claude)** (web, desktop, mobile) | **Customize → Connectors → Add → Add custom connector**, paste `https://customermates.com/api/v1/mcp`, sign in, click **Approve**. On Claude Team and Enterprise an owner adds it first. |
| **[ChatGPT](https://customermates.com/docs/connect-custom-connector#chatgpt)** on the web; OpenAI names the Business, Enterprise and Edu plans for custom MCP servers, and account and workspace policies apply | **[Plugins](https://chatgpt.com/plugins) → + → Add custom MCP server**, the same address, authentication **OAuth**, **Create as a plugin**, sign in, click **Approve** |
| **[Claude Code](https://customermates.com/docs/connect-cli#claude-code)** | [Create an API key](https://customermates.com/docs/connect-cli#create-an-api-key), then run `claude mcp add --transport http customermates https://customermates.com/api/v1/mcp --header "x-api-key: YOUR_KEY"` |
| **Codex, Cursor, Gemini CLI** | [One section per client](https://customermates.com/docs/connect-cli) |
| Any other MCP client | [Endpoint and header](https://customermates.com/docs/mcp#the-endpoint) |

On your own server the address is `<BASE_URL>/api/v1/mcp`, where `<BASE_URL>` is the address you open Customermates at. Claude Code, Codex, Cursor and Gemini CLI also reach a local address. The connectors in Claude and ChatGPT run in their provider's cloud, so they need an address that is reachable from the internet over HTTPS.

Then ask for something real:

> Pull the last ten contacts I created. Any without an email address?

> Create a contact for Jane Doe at Initech, link it to the Initech organization, and start a deal for 12 hours of consulting.

> Which client conversations are waiting for my reply? Draft an answer to the oldest one and save it as a draft.

The last one needs a connected channel, which is a Cloud feature from the Pro plan; the draft waits in the conversation until you review and send it. All tools and the protocol details are in the [MCP reference](https://customermates.com/docs/mcp).

## ⭐ Key Features

In both editions:

- Contacts, organizations, deals, services and tasks as lists you shape yourself: your own fields, stages, linked records, and views as table, board or calendar (a self-hosted workspace starts empty)
- MCP server for your own AI client, and a REST API with OpenAPI documentation
- Webhooks and the n8n trigger (on Cloud from the Starter plan), and a [community node for n8n](https://github.com/customermates/n8n-nodes-crm)
- Automations without AI: when a record changes, on a date or on a schedule, create a follow-up, notify your team or call a webhook
- Role-based access control and an audit log
- Several isolated workspaces per login (on Cloud each with its own plan), each with its own data model, members and API keys; one connector in Claude or ChatGPT covers them all
- Import from Excel or CSV; export to Excel or JSON, one list at a time

Only on Cloud:

- One inbox for LinkedIn, email, WhatsApp, Instagram, Telegram and Messenger beside each client, with calendar sync and booking pages (from the Pro plan; the number of connected accounts depends on the plan)
- Mate, the built-in assistant (paid plans and trial); with the inbox, from the Pro plan, Mate drafts replies for you to review, edit and send
- Routines: Mate works on a schedule or when a record changes (paid plans and trial)
- AI workspace setup in onboarding: you describe your business, and Mate builds lists, a pipeline and a dashboard to start from (paid plans and trial)

Single sign-on and white-labelling are not built into either edition; both are available as contracted work under an enterprise agreement (see [Compare editions](https://customermates.com/docs/compare-editions)).

## Product film

The 73 second product film shows the workspace: client conversations from email, LinkedIn and WhatsApp in one inbox, Mate drafting the reply and the next step, and the same records open to Claude, ChatGPT or any agent that speaks MCP.

[Watch the film](public/customermates-film.mp4) (`public/customermates-film.mp4` in this repository, 15 MB). The German, French, Spanish and Italian pages of customermates.com show the film in their language: [German, 81 seconds](public/customermates-film-de.mp4), [French, 84 seconds](public/customermates-film-fr.mp4), [Spanish, 80 seconds](public/customermates-film-es.mp4), [Italian, 83 seconds](public/customermates-film-it.mp4).

## 📊 Cloud or self-hosted?

Customermates runs Cloud for you. The Community Edition you host yourself, without the Cloud-only features. The table compares the two; the full list is on [Compare editions](https://customermates.com/docs/compare-editions).

| Criterion | Cloud | Self-Hosted |
| --- | --- | --- |
| Pricing | [monthly per-seat plans](https://customermates.com/pricing) | free Community Edition + infra costs |
| Setup Time | 2 minutes | a few minutes to the first sign-in on a machine with Docker; add your proxy, TLS and Resend |
| Maintenance Required | None | Docker, Postgres, proxy, TLS, backups |
| Updates | Automatic | `docker compose pull && docker compose up -d` |
| EU-hosted | ✅ | wherever you put it |
| Backups | Automatic daily | You configure |
| Users | per plan; the Free plan has a member limit ([plans](https://customermates.com/pricing)) | unlimited |
| Records | per plan; the Free plan has a record limit ([plans](https://customermates.com/pricing)) | unlimited |
| Unified inbox and calendar sync | from the Pro plan | ❌ (Cloud feature) |
| Mate (hosted assistant), Routines, AI workspace setup | paid plans and trial | ❌ (Cloud feature); your own AI client through MCP works |
| Single sign-on, white-labelling | Not built in; contracted work by agreement | Not built in; contracted work by agreement |

If you want the full decision guide, see the [Self-hosting docs](https://customermates.com/docs/self-hosting).

## 🐳 Self-Hosting

Self-hosting is two files (`docker-compose.yml` and `.env`) plus `docker compose up -d`. No `git clone`, no build step. The published image at `ghcr.io/customermates/customermates:latest` applies pending migrations every time it starts.

### Prerequisites

- Docker and Docker Compose v2.
- A domain name if you want TLS (optional for local).
- At least 2 GB RAM for the app container (it idles at about 1.4 GB; the image sizes its heap to three quarters of the container's memory limit, or to `NODE_HEAP_MB`), plus the database, and a couple of GB of disk per thousand records.

### Setup

```bash
mkdir customermates && cd customermates
curl -fsSL https://raw.githubusercontent.com/customermates/customermates/main/docker-compose.yml -o docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/customermates/customermates/main/.env.selfhost.template -o .env
# set the required values in .env, see below
docker compose up -d
```

Required `.env` values:

- `BETTER_AUTH_SECRET`: empty in the template; set a random string (`openssl rand -hex 32`). It signs sessions and every signed link. Docker Compose does not start without it, and the app does not start with a placeholder or fewer than 32 characters.
- `POSTGRES_PASSWORD`: empty in the template; set a random string (`openssl rand -hex 32`) before the first start.
- `BASE_URL`: your public URL (e.g. `https://crm.example.com`).
- `RESEND_API_KEY` and `RESEND_OPERATOR_EMAIL`: for the sign-up confirmation code, password reset and invitation emails (Resend only, no SMTP). For a first try they can stay empty: the app log then shows each new account's confirmation code, `docker compose logs app | grep "Confirmation code"`.

Optional: uncomment `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, or `AZURE_AD_CLIENT_ID` and `AZURE_AD_CLIENT_SECRET`, to offer sign-in with Google or Microsoft. See [Can users sign in with Google or Microsoft?](https://customermates.com/docs/self-hosting#can-users-sign-in-with-google-or-microsoft).

Scheduled work (date automations, automations on a schedule, notification digests, emptying Trash after 30 days) runs inside the app container: it calls its own `/api/cron/record-deliveries` every five minutes and `/api/cron/lifecycle` once a day, and the log shows `[scheduler] started`. Nothing to set up; `CRON_SECRET` and `SELF_HOSTED_SCHEDULER=off` are only for running your own scheduler instead. See [Which scheduled jobs must I run?](https://customermates.com/docs/self-hosting#scheduled-jobs).

### What the self-hosted edition does not include

Self-hosted runs the Starter feature set without seat or record limits. These stay Cloud-only: connected messaging accounts and the unified inbox (email, LinkedIn, WhatsApp, Instagram, Telegram, Messenger), connected calendars and booking pages, the hosted assistant Mate, Routines and the AI workspace setup, so a new self-hosted workspace starts empty. AI clients such as Claude, ChatGPT or Cursor connect through MCP with your own AI provider. Email goes out through Resend only; there is no SMTP option. Single sign-on and white-labelling exist in neither edition. Details: [Which features are not available when self-hosting?](https://customermates.com/docs/self-hosting#which-features-are-not-available-when-self-hosting)

First boot takes ~1 minute while Prisma applies migrations. Watch with `docker compose logs -f app`, then open `<BASE_URL>/auth/signup`.

### Day-to-day

```bash
docker compose pull && docker compose up -d   # update
docker compose up -d                           # apply .env changes
docker compose logs -f app                     # logs
```

Front the app with a reverse proxy (Caddy, nginx, Traefik) for TLS and set `BASE_URL` to the public `https://` address. Customermates takes the scheme and host for its links from `BASE_URL` and sets secure cookies when it uses `https://`, so `X-Forwarded-Proto` is not required. The proxy must pass on the original `Host` header, because the app rejects form submissions whose origin does not match it, including sign-in and sign-up. It must also append the client address to `X-Forwarded-For` (Caddy and Traefik do; in nginx add `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`), because the app limits sign-in attempts and public requests per client address; set `TRUSTED_PROXY_HOPS` when more than one proxy is in front. The Compose file publishes the app port on `127.0.0.1` only, so a proxy on the same machine reaches it and other machines do not; a proxy in a container reaches the app over a shared Docker network instead. If clients must reach the port without a proxy, set `APP_BIND_ADDRESS=0.0.0.0` and `TRUSTED_PROXY_HOPS=0`: the app then cannot tell visitors apart, so failed sign-ins are limited per account only and trying one password against many accounts is not slowed down.

More docs:

- [Self-Hosting (install and manage)](https://customermates.com/docs/self-hosting)
- [Architecture and security](https://customermates.com/docs/architecture-security)

## 🛠️ Development

Built with Next.js 16, React 19, TypeScript, Prisma 7 and PostgreSQL, with background work on the Workflow DevKit and the MCP server on the official TypeScript SDK.

Create an isolated worktree and run Customermates locally:

```bash
git fetch origin main
git worktree add ../customermates-my-change -b feat/my-change origin/main
cd ../customermates-my-change
nvm use
yarn db:provision
cp .env.cloud.template .env
# Paste the printed DATABASE_URL and DIRECT_URL into .env.
yarn install --frozen-lockfile
yarn db:reset
yarn dev
```

`yarn db:provision` creates a PostgreSQL 17 container and named volume owned by the current worktree. Re-running it is idempotent. `yarn db:reset` applies the migrations, seeds the database, and prepares the workflow schemas. Replacing the database volume is destructive and only happens with `yarn db:provision --recreate`; use `yarn db:provision --destroy` to remove the worktree's owned database when the worktree is retired.

Useful scripts:

- `yarn dev`
- `yarn build`
- `yarn lint`
- `yarn openapi:generate`
- `yarn db:provision`
- `yarn db:reset`
- `yarn verify:fast`

To verify a change, see [Verifying a product change](docs/engineering/verifying-a-change.md); the browser suite and its helpers are described in [tests/e2e/README.md](tests/e2e/README.md).

## 📚 Documentation

The docs cover:

- product overview and CRM comparison
- self-hosting and operations
- API integrations and OpenAPI
- MCP and n8n
- architecture and security

Start here: [customermates.com/docs](https://customermates.com/docs)

## 💬 Questions, bugs and security reports

GitHub Issues are turned off for this repository. Report a bug or ask a question through the contact options at [customermates.com](https://customermates.com); report a suspected vulnerability privately as described in the [security policy](.github/SECURITY.md). How to contribute code is in [CONTRIBUTING.md](.github/CONTRIBUTING.md).

## 📄 License

Customermates is source-available and fair-code, distributed under the [Sustainable Use License](./LICENSE.md) and the [Customermates Enterprise License](./ee/LICENSE.md).

- Source available: the source code is always visible, and you can change it for your own use.
- Self-hostable: run it on your own infrastructure for your own business, free of charge.

Enterprise licences are available for additional features and support. The code in `ee/` and every Enterprise Feature needs one. What you may and may not do, with examples, is in [`LICENSING.md`](./LICENSING.md).

The official Community image at `ghcr.io/customermates/customermates` is built from the shared codebase and contains compiled commercial support code. The limited Community Build permission in [`ee/LICENSE.md`](./ee/LICENSE.md) allows you to run it where documented `APP_MODE=self-hosted` operation necessarily executes it; it does not license Enterprise Feature use.

Contributor terms are in [`.github/CLA.md`](./.github/CLA.md). The name and logo are covered by the [trademark policy](./TRADEMARK.md).

Third-party components keep their own licenses, listed in [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md) and [`NOTICE`](./NOTICE). The address formats from Google libaddressinput that ship with Customermates and the postal codes it downloads from GeoNames are licensed under CC BY 4.0, see [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
