import { beforeEach, describe, expect, it, vi } from "vitest";

const logRuntimeEvent = vi.hoisted(() => vi.fn());
vi.mock("@/core/utils/audit-log", () => ({ logRuntimeEvent }));

const WORKSPACE_PAGE =
  "https://app.customermates.com/en/w/acme-gmbh/records/10000000-0000-4000-8000-000000000001/20000000-0000-4000-8000-000000000002?tab=files&email=ada@example.com#notes";

let address = 0;

function post(body: string, contentType: string, headers: Record<string, string> = {}) {
  return new Request("https://app.customermates.com/api/csp-report", {
    method: "POST",
    headers: { "content-type": contentType, "x-real-ip": `10.0.0.${++address}`, ...headers },
    body,
  });
}

function reportUri(fields: Record<string, unknown>) {
  return JSON.stringify({
    "csp-report": {
      "document-uri": WORKSPACE_PAGE,
      referrer: "https://www.google.com/search?q=private",
      "violated-directive": "img-src",
      "effective-directive": "img-src",
      "original-policy": "img-src 'self' data: blob:; report-uri /api/csp-report; report-to csp",
      disposition: "report",
      "blocked-uri": "https://media.licdn.com/dms/image/v2/profile-photo.jpg?e=1&t=secret",
      "status-code": 200,
      "script-sample": "",
      ...fields,
    },
  });
}

function reportingApi(entries: Array<Record<string, unknown>>) {
  return JSON.stringify(
    entries.map((body) => ({
      type: "csp-violation",
      age: 10,
      url: WORKSPACE_PAGE,
      user_agent: "Mozilla/5.0",
      body: {
        documentURL: WORKSPACE_PAGE,
        referrer: "",
        effectiveDirective: "img-src",
        originalPolicy: "img-src 'self' data: blob:",
        disposition: "report",
        statusCode: 200,
        sample: "",
        ...body,
      },
    })),
  );
}

async function route() {
  return import("../route");
}

beforeEach(() => {
  vi.resetModules();
  logRuntimeEvent.mockReset();
});

describe("CSP report endpoint", () => {
  it("accepts a report-uri body and logs only the blocked origin, directive and a document path without values", async () => {
    const { POST } = await route();

    const response = await POST(post(reportUri({}), "application/csp-report"));

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(logRuntimeEvent).toHaveBeenCalledExactlyOnceWith({
      level: "info",
      kind: "csp-report",
      at: expect.any(String),
      directive: "img-src",
      blocked: "https://media.licdn.com",
      documentPath: "/en/w/:workspace/records/:id/:id",
      disposition: "report",
    });
    const logged = JSON.stringify(logRuntimeEvent.mock.calls);
    for (const part of ["acme-gmbh", "ada@example.com", "secret", "profile-photo", "google", "tab=files", "10.0.0"])
      expect(logged).not.toContain(part);
  });

  it("accepts a Reporting API batch, keeps CSP violations only and logs each distinct one once", async () => {
    const { POST } = await route();
    const body = JSON.parse(
      reportingApi([
        { blockedURL: "https://lh3.googleusercontent.com/a/photo=s96-c" },
        { blockedURL: "https://lh3.googleusercontent.com/a/other-photo" },
        { blockedURL: "data" },
        { blockedURL: "blob" },
      ]),
    ) as unknown[];
    body.push({ type: "deprecation", url: WORKSPACE_PAGE, body: { id: "x", message: "old API" } });

    const response = await POST(post(JSON.stringify(body), "application/reports+json"));

    expect(response.status).toBe(204);
    expect(logRuntimeEvent.mock.calls.map(([event]) => (event as { blocked: string }).blocked)).toEqual([
      "https://lh3.googleusercontent.com",
      "data",
      "blob",
    ]);
  });

  it("logs a violation again only after it has not been seen for an hour on this instance", async () => {
    const { POST } = await route();

    await POST(post(reportUri({}), "application/csp-report"));
    await POST(post(reportUri({}), "application/csp-report; charset=utf-8"));
    await POST(post(reportUri({ "blocked-uri": "https://images.example.org/logo.png" }), "application/json"));

    expect(logRuntimeEvent).toHaveBeenCalledTimes(2);
  });

  it("names only the scheme of an image blocked inside an email frame, which inherits the page policy", async () => {
    const { POST } = await route();

    await POST(
      post(
        reportUri({
          "document-uri": "about:srcdoc",
          "blocked-uri": "https://tracking.sender.example/open?recipient=ada@example.com",
        }),
        "application/csp-report",
      ),
    );

    expect(logRuntimeEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ blocked: "https:", documentPath: "about:srcdoc", directive: "img-src" }),
    );
  });

  it("drops a body over the size cap, whether declared or streamed, with 204 and without logging", async () => {
    const { POST } = await route();
    const oversized = reportUri({ "script-sample": "x".repeat(40_000) });

    expect((await POST(post(oversized, "application/csp-report"))).status).toBe(204);
    const streamed = new Request("https://app.customermates.com/api/csp-report", {
      method: "POST",
      headers: { "content-type": "application/reports+json", "x-real-ip": "10.1.0.1" },
      body: new ReadableStream({
        start(controller) {
          for (let index = 0; index < 5; index++) controller.enqueue(new TextEncoder().encode("x".repeat(10_000)));
          controller.close();
        },
      }),
      duplex: "half",
    } as RequestInit);
    expect((await POST(streamed)).status).toBe(204);
    expect(logRuntimeEvent).not.toHaveBeenCalled();
  });

  it("refuses other content types and answers 204 without logging for bodies it cannot read", async () => {
    const { POST } = await route();

    expect((await POST(post(reportUri({}), "text/plain"))).status).toBe(415);
    expect((await POST(post("{not json", "application/csp-report"))).status).toBe(204);
    expect((await POST(post(JSON.stringify({ unrelated: true }), "application/csp-report"))).status).toBe(204);
    expect(
      (await POST(post(reportUri({ "effective-directive": "img-src; script-src *" }), "application/csp-report")))
        .status,
    ).toBe(204);
    expect(logRuntimeEvent).not.toHaveBeenCalled();
  });

  it("stops logging for one address after thirty reports a minute and still answers 204", async () => {
    const { POST } = await route();
    const from = { "x-real-ip": "10.2.0.1" };

    for (let index = 0; index < 31; index++) {
      const response = await POST(
        post(reportUri({ "blocked-uri": `https://host-${index}.example.com/a.png` }), "application/csp-report", from),
      );
      expect(response.status).toBe(204);
    }

    expect(logRuntimeEvent).toHaveBeenCalledTimes(30);
  });

  it("counts reports without a known client address together under the same limit", async () => {
    const { POST } = await route();

    for (let index = 0; index < 31; index++) {
      const response = await POST(
        new Request("https://app.customermates.com/api/csp-report", {
          method: "POST",
          headers: { "content-type": "application/csp-report" },
          body: reportUri({ "blocked-uri": `https://anonymous-${index}.example.com/a.png` }),
        }),
      );
      expect(response.status).toBe(204);
    }

    expect(logRuntimeEvent).toHaveBeenCalledTimes(30);
  });
});
