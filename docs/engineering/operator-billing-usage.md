# Operator billing usage

Billable usage per workspace and month lives in the operator console and in the MCP tool `get_operator_usage`. Both read the same usage ledger in the product (`features/billing-usage`, `ee/operator`); background in [Product architecture and platform map](./architecture.md). Use it to read seats, channels or subscription details per workspace for a calendar month, to invoice, to check an Enterprise contract, or to answer how many workspaces pay and how they are billed.

**Workspace identity.** Labels show the company name, otherwise the owner's email plus the short company id, or just the short id when no users exist. Reconcile workspaces on the full company id: names and owner emails can be shared.

1. **Check access.** Platform operator access belongs to the login and applies in every workspace. An operator grants or revokes it in Operator Console > Users > open the user > Operator. It needs a verified email and at least one active membership. Nobody can remove, deactivate or delete the last operator who can still act.
2. **Read the monthly summary.** Open Operator Console > Usage and pick the month (calendar month, UTC). Per workspace:
   - **Seats:** every member who was active at any time in the month, counted for the whole month.
   - **Peak channels:** the highest number of messaging channels connected at the same time, and when that was reached.
   - **Active seats now** and **connected channels now.**
   - **Plan, subscription status and billing:** "Lemon Squeezy" or "billed manually" (Enterprise contracts). These show today's state, not the month's.

   The line above the table counts workspaces whose subscription status is Active by billing source; MCP reports that count as `subscriptions.paying`. It can include internal workspaces and manually enabled Enterprise accounts. It does not establish that every account paid, whether a manual account is free, or what price was agreed. When reconciling customers against it, exclude internal workspace ids and keep unconfirmed commercial values unset.
3. **Treat starred months as estimates.** A `*` marks history that is reconstructed or partly estimated. Exact recording starts on 19 October 2026; earlier months are rebuilt from the activity log and legal notices, and workspaces deleted before then are missing.
4. **Open one workspace.** In Operator Console > Workspaces, open the workspace. The **Billing usage** section has its own month picker and lists each seat (person, role, added, deactivated) and each channel (provider, account, connected, disconnected).
5. **Export.** On the Usage page, **CSV file** downloads the month's summary, including plan, subscription status, billing source, quantity and period end. The CSV keeps `workspace_id` and `workspace` and appends `owner_email` (empty when unavailable). Reconcile on `month` and `workspace_id`.
6. **Use an AI client.** The MCP tool `get_operator_usage` (`month` as YYYY-MM, optional `companyId`) returns the same data, plus subscription totals by billing, plan and status. Each workspace includes `companyId`, `workspaceLabel` and nullable `ownerEmail` (null for deleted workspaces or when no owner exists). Only operator logins see it, from any workspace's connection.
7. **Know the repair job.** A job runs daily at 03:30 UTC (`/api/cron/billing-usage`) and records any change the app missed, marked as estimated. A failed run, or a workspace that still fails after three retries, is reported as an application error (Vercel Runtime Logs). Deleted workspaces keep their counts; their labels use the company name or short id without owner email.
8. **Deleting a workspace.** Type the exact label shown in the delete dialog. The server checks the current label and deletes only the selected company id.
