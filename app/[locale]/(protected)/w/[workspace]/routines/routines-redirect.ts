import { canonicalAutomationsSearch } from "../automations/components/automation-kind-filter";

type SearchParams = Record<string, string | string[] | undefined>;

export function routinesRedirectPath(params: SearchParams): string {
  const search = canonicalAutomationsSearch({ ...params, kind: "routine" });
  return search ? `/automations?${search}` : "/automations";
}
