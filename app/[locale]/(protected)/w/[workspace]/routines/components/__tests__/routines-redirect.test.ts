import { describe, expect, it } from "vitest";

import { canonicalAutomationsSearch } from "../../../automations/components/automation-kind-filter";
import { routinesRedirectPath } from "../../routines-redirect";

const ROUTINES_ONLY = "filters=automationKind%3Ain%3Aroutine";

describe("the old Routines address", () => {
  it("opens the Automations page on its routines with the address that page keeps, so it needs no second redirect", () => {
    expect(routinesRedirectPath({})).toBe(`/automations?${ROUTINES_ONLY}`);
    const search = routinesRedirectPath({ focus: "routine:8d7a" }).split("?")[1] ?? "";
    expect(canonicalAutomationsSearch(Object.fromEntries(new URLSearchParams(search)))).toBeNull();
  });

  it("keeps the query of an old link, so a focused routine still opens", () => {
    expect(routinesRedirectPath({ focus: "routine:8d7a", view: "abc" })).toBe(
      `/automations?focus=routine%3A8d7a&view=abc&${ROUTINES_ONLY}`,
    );
    expect(routinesRedirectPath({ tag: ["a", "b"], empty: undefined })).toBe(
      `/automations?tag=a&tag=b&${ROUTINES_ONLY}`,
    );
  });

  it("does not let a carried kind change where the page now lives", () => {
    expect(routinesRedirectPath({ kind: "rule", page: "2" })).toBe(`/automations?page=2&${ROUTINES_ONLY}`);
  });

  it("keeps filters an old link already carries", () => {
    expect(routinesRedirectPath({ filters: "name:contains:digest" })).toBe(
      "/automations?filters=name%3Acontains%3Adigest",
    );
  });
});
