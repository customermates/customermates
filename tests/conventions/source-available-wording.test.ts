import { describe, expect, it } from "vitest";

import { scanRepositoryWording, scanWording } from "./source-available-scan";
import { REPO_SCAN_TIMEOUT_MS } from "./walk";

const page = (body: string) => `---\ntitle: "A page"\n---\n\n${body}\n`;

describe("source-available wording", () => {
  it(
    "never calls Customermates open source in content, messages or listings",
    () => {
      const findings = scanRepositoryWording().map((finding) => `${finding.file}:${finding.line} ${finding.text}`);

      expect(findings).toEqual([]);
    },
    REPO_SCAN_TIMEOUT_MS,
  );

  it("flags a claim about Customermates in prose, titles, badges and comparison tables", () => {
    expect(scanWording("content/blog-posts/en/x.mdx", page("Customermates is an open source CRM."))).toHaveLength(1);
    expect(
      scanWording("content/blog-posts/en/x.mdx", page("Twenty and Customermates are both open source.")),
    ).toHaveLength(1);
    expect(scanWording("content/blog-posts/de/x.mdx", page("Customermates ist quelloffen."))).toHaveLength(1);
    expect(scanWording("content/homepage/en/x.mdx", page("Open source"))).toHaveLength(1);
    expect(
      scanWording("content/compare-pages/en/x.mdx", `---\ntitle: "HubSpot Alternative: Open Source CRM"\n---\n`),
    ).toHaveLength(1);
    expect(
      scanWording(
        "content/compare-pages/en/x.mdx",
        page("| | Customermates | Twenty |\n| --- | --- | --- |\n| Licence | Open source core | AGPL |"),
      ),
    ).toHaveLength(1);
  });

  it("lets only the comparison of open source CRMs carry the words in its title, and never beside our name", () => {
    const titled = (title: string) => `---\ntitle: "${title}"\n---\n`;

    expect(scanWording("content/blog-posts/en/open-source-crm.mdx", titled("Open Source CRM: 13 Systems"))).toEqual([]);
    expect(scanWording("content/blog-posts/en/x.mdx", titled("Open Source CRM: 13 Systems"))).toHaveLength(1);
    expect(
      scanWording("content/blog-posts/en/open-source-crm.mdx", titled("Customermates, an Open Source CRM")),
    ).toHaveLength(1);
    expect(
      scanWording("content/blog-posts/en/open-source-crm.mdx", page("Customermates is an open source CRM.")),
    ).toHaveLength(1);
  });

  it("lets the licence explanation, questions and other products through", () => {
    expect(
      scanWording("content/blog-posts/en/x.mdx", page("Twenty is open source. Customermates is source-available.")),
    ).toEqual([]);
    expect(
      scanWording("content/blog-posts/en/x.mdx", page("Customermates is source-available, not open source.")),
    ).toEqual([]);
    expect(scanWording("content/blog-posts/en/x.mdx", page("Is Customermates open source?"))).toEqual([]);
    expect(
      scanWording("content/blog-posts/en/x.mdx", page('<FaqItem question="Is Customermates open source?">')),
    ).toEqual([]);
    expect(scanWording("content/homepage/en/x.mdx", page("    - id: faq-open-source"))).toEqual([]);
    expect(
      scanWording("content/blog-posts/en/x.mdx", page("## Is it open source? [#is-customermates-open-source]")),
    ).toEqual([]);
    expect(
      scanWording(
        "content/blog-posts/en/x.mdx",
        page('> Customermates, "Memory of six CRMs". https://customermates.com/en/blog/open-source-crm#measured-memory'),
      ),
    ).toEqual([]);
    expect(
      scanWording("content/homepage/en/x.mdx", page("SuiteCRM, EspoCRM and Twenty are open source CRMs.")),
    ).toEqual([]);
    expect(
      scanWording(
        "content/compare-pages/en/x.mdx",
        `---\ntitle: "SuiteCRM Alternatives: Open Source and Source-Available CRMs"\n---\n`,
      ),
    ).toEqual([]);
    expect(
      scanWording(
        "content/compare-pages/en/x.mdx",
        page("| | Customermates | Twenty |\n| --- | --- | --- |\n| Licence | Source-available | Open source (AGPL) |"),
      ),
    ).toEqual([]);
  });
});
