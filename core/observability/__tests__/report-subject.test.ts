import { afterEach, describe, expect, it, vi } from "vitest";

import { errorReport } from "../error-report";
import { reportSubject } from "../report-subject";

const context = {
  user: { id: "user-1" },
  tags: { companyId: "company-1", kind: "cleanup-failure" },
  contexts: { workflow: { workflowName: "synthetic" } },
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("reportSubject", () => {
  it("names the workspace, the user and the workflow of a failure on the server", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORTING_BUILD_ID", "build-1");
    const subject = { tenant: { userId: "user-1", companyId: "company-1" }, workflowName: "synthetic" };

    expect(reportSubject(context, "server")).toEqual(subject);
    expect(errorReport(new Error("failed"), "server", context)).toMatchObject(subject);
  });

  it("leaves the person out of a report from the browser", () => {
    expect(reportSubject(context, "browser").tenant).toBeUndefined();
  });

  it("keeps opaque ids only", () => {
    expect(reportSubject({ user: { id: "person@example.com" }, tags: { companyId: "a b" } }, "server")).toEqual({});
    expect(reportSubject({ contexts: { workflow: { workflowName: "to person@example.com" } } }, "server")).toEqual({
      workflowName: "to [redacted email]",
    });
  });
});
