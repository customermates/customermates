import type { RecordAccessPolicy } from "@/features/records/record-access";
import type { IncomingWebhookRepo, StoredIncomingWebhook } from "./incoming-webhook.repo";

type Access = Awaited<ReturnType<RecordAccessPolicy["load"]>>;

export function mayManageIncomingWebhook(access: Access, typeId: string): boolean {
  return Boolean(access.actor && access.allowed(typeId, "create"));
}

export async function findManagedIncomingWebhook(
  repo: Pick<IncomingWebhookRepo, "findWebhook">,
  policy: Pick<RecordAccessPolicy, "load">,
  id: string,
  read = false,
): Promise<StoredIncomingWebhook | null> {
  const [stored, access] = await Promise.all([repo.findWebhook(id), policy.load()]);
  if (!stored || !mayManageIncomingWebhook(access, stored.typeId)) return null;
  return !read || access.canReadType(stored.typeId) ? stored : null;
}
