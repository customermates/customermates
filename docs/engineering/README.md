# Engineering documentation

How Customermates is built, shipped and operated. These pages explain what the code and the convention tests cannot show on their own: the reasons behind the rules, the traps, and the route from a local change to production. For user-facing behaviour read the [product documentation](https://customermates.com/docs). For branch names, commit headers and pull-request sections read [CONTRIBUTING.md](../../.github/CONTRIBUTING.md).

The code on `main` is the authority. When a page and the code disagree, fix the page in the same pull request ([Making a product change](./making-a-product-change.md), step 13).

| Page | Covers |
| --- | --- |
| [Patterns](./patterns.md) | Start here before writing code: one rule and one file to copy for each recurring question about files, requests, screens, tests and design |
| [Product architecture and platform map](./architecture.md) | Stack, module map, request path, workspaces, the record model, background jobs, cron routes, platform systems |
| [Backend engineering](./backend.md) | Interactors, decorators, tenancy, the error model, REST and MCP adapters, authentication, AI-managed saved views |
| [Frontend engineering and marketing pages](./frontend.md) | App Router layout, static marketing pages, stores and forms, loading states, design system, data views, internationalization, the marketing visual system |
| [Hosting, database and error monitoring](./hosting-and-deployment.md) | Vercel topology and previews, the build, the demo environment, PostgreSQL environments and schema changes, error reports, incident response |
| [Mate assistant](./mate-assistant.md) | Hosted assistant runtime: model routing, approvals, routines, tool policy, credits, retrieval, web search, live checks, data flow |
| [Knowledge Base and website import](./knowledge-base.md) | Workspace Knowledge Base pages, permissions, search and indexing, agent operations, the website import workflow |
| [Messaging and Unipile](./messaging.md) | The messaging pipeline, provider support, failure semantics, connected-account lifecycle, development verification against Unipile |
| [Making a product change](./making-a-product-change.md) | The route from branch to production, protection on `main`, what CI runs, the minimum proof per change, review, the n8n node |
| [Verifying a product change](./verifying-a-change.md) | `yarn verify:fast` and `yarn verify:full` (the full end-to-end gate before a merge, on GitHub), reading the results, the known-failure baseline, live draft-send checks |
| [Billing providers](./billing.md) | Plan catalog to provider bindings, the Lemon Squeezy and Stripe paths, the billing switch, webhooks, moving subscribers, billing scripts and tests |
| [Operator billing usage](./operator-billing-usage.md) | Reading seats, channels and subscriptions per workspace in the operator console and through MCP |

Related material elsewhere in this folder tree: [docs/mcp](../mcp/claude-directory-tool-run-2026-11-11.md) holds the record of an MCP tool run for the Claude connector directory.
