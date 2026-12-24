import assert from "node:assert/strict";
import { test } from "node:test";

import { bumpVersion, classify, imageVersion, isContent, planRelease, reportedBy } from "./release-plan.mjs";

const code = ["features/records/record-access.ts"];

test("fix and perf raise the patch, feat the minor, a bang or BREAKING CHANGE the major", () => {
  assert.equal(classify({ subject: "fix(webhooks): check list access (#380)", files: code }).level, "patch");
  assert.equal(classify({ subject: "perf(app): poll less often (#375)", files: code }).level, "patch");
  assert.equal(classify({ subject: "feat(inbox): add folders (#300)", files: code }).level, "minor");
  assert.equal(classify({ subject: "feat(api)!: drop the v0 routes (#301)", files: code }).level, "major");
  assert.equal(
    classify({
      subject: "fix(api): rename a field (#302)",
      prBody: "## Summary\n\nBREAKING CHANGE: field renamed",
      files: code,
    }).level,
    "major",
  );
  assert.deepEqual(bumpVersion([1, 1, 1], "patch"), [1, 1, 2]);
  assert.deepEqual(bumpVersion([1, 1, 1], "minor"), [1, 2, 0]);
  assert.deepEqual(bumpVersion([1, 1, 1], "major"), [2, 0, 0]);
});

test("seo, chore, ci, docs, test and content-only merges make no release", () => {
  const none = (subject, files = code) => classify({ subject, files }).release;
  assert.equal(none("feat(seo): daily 2026-12-10, docs intro (#378)"), false);
  assert.equal(none("fix(seo): repair a canonical (#370)"), false);
  for (const type of ["chore", "ci", "docs", "test", "refactor", "build", "style", "revert"])
    assert.equal(none(`${type}(app): something (#1)`), false);
  assert.equal(none("feat(marketing): new comparison page (#5)", ["content/compare-pages/en/hubspot.mdx"]), false);
  assert.equal(
    none("fix(docs): correct the setup steps (#6)", [
      "content/docs/en/self-hosting.mdx",
      "content/docs/en/mcp-catalog-summaries.json",
      "public/downloads/claude-skills/crm/SKILL.md",
    ]),
    false,
  );
  assert.equal(none("not a conventional header"), false);
});

test("content means the same files as the daily SEO merge, never pricing, legal, auth or code", () => {
  assert.equal(isContent("content/blog-posts/de/crm-for-agencies.mdx"), true);
  assert.equal(isContent("content/homepage/en.mdx"), true);
  assert.equal(isContent("content/pricing/en.mdx"), false);
  assert.equal(isContent("content/legal/en/terms.mdx"), false);
  assert.equal(isContent("content/auth/en/sign-in.mdx"), false);
  assert.equal(isContent("content/docs/en/legal/imprint.mdx"), false);
  assert.equal(isContent("app/[locale]/page.mdx"), false);
  assert.equal(isContent("core/seo/route-aliases.ts"), false);
  assert.equal(isContent("i18n/locales/en.json"), false);
  assert.equal(
    classify({
      subject: "fix(docs): page and redirect (#7)",
      files: ["content/docs/en/a.mdx", "core/seo/route-aliases.ts"],
    }).release,
    true,
  );
});

test("Reported-by lines put the change under Security with its reporter", () => {
  assert.deepEqual(reportedBy("## Context\n\nReported-by: @carfeii\nreported-by:  Aleix Pascual \n"), [
    "@carfeii",
    "Aleix Pascual",
  ]);
  const plan = planRelease({
    previousTag: "v1.1.1",
    fallbackVersion: "1.1.1",
    repository: "customermates/customermates",
    commits: [
      { subject: "feat(seo): daily 2026-12-11 (#390)", files: ["content/blog/en/x.mdx"] },
      { subject: "fix(webhooks): check list access (#391)", prBody: "Reported-by: Aleix Pascual", files: code },
      { subject: "feat(inbox): add folders (#392)", files: code },
      { subject: "fix(ui): align the drawer (#393)", files: ["components/drawer.tsx"] },
      { subject: "chore(deps): bump next (#394)", files: ["package.json"] },
    ],
  });
  assert.equal(plan.tag, "v1.2.0");
  assert.equal(
    plan.notes,
    [
      "## Security",
      "",
      "- check list access (#391). Reported by Aleix Pascual.",
      "",
      "## Features",
      "",
      "- add folders (#392)",
      "",
      "## Fixes",
      "",
      "- align the drawer (#393)",
      "",
      "**Full changelog:** https://github.com/customermates/customermates/compare/v1.1.1...v1.2.0",
      "",
    ].join("\n"),
  );
});

test("a merge from a security advisory's private fork is a fix under Security, with or without its title", () => {
  const merge = (body, files = code) => classify({ subject: "Merge commit from fork", body, files });
  assert.equal(merge("").level, "patch");
  assert.equal(merge("feat(auth): add a second check").level, "patch");
  assert.equal(merge("chore(deps): bump next").release, true);
  assert.equal(merge("cause: the route trusted the id").summary, merge("").summary);
  assert.equal(merge("", ["content/docs/en/self-hosting.mdx"]).release, true);
  assert.equal(merge("fix(api)!: drop the old token format").level, "major");
  assert.equal(merge("fix(api): rename a field\n\nBREAKING CHANGE: field renamed").level, "major");
  assert.equal(classify({ subject: "Merge branch 'main' into fork", files: code }).release, false);
  const plan = planRelease({
    previousTag: "v1.8.0",
    fallbackVersion: "1.1.1",
    repository: "customermates/customermates",
    commits: [
      { subject: "Merge commit from fork", files: code },
      { subject: "Merge commit from fork", body: "Advisory fix 1", files: code },
      { subject: "Merge commit from fork", body: "fix(webhooks): check list access (#1)\n\nReported-by: @carfeii" },
      { subject: "fix(ui): align the drawer (#393)", files: ["components/drawer.tsx"] },
    ],
  });
  assert.equal(plan.tag, "v1.8.1");
  assert.equal(
    plan.notes,
    [
      "## Security",
      "",
      "- fix a vulnerability, see the security advisories of this repository",
      "- fix a vulnerability, see the security advisories of this repository",
      "- check list access. Reported by @carfeii.",
      "",
      "## Fixes",
      "",
      "- align the drawer (#393)",
      "",
      "**Full changelog:** https://github.com/customermates/customermates/compare/v1.8.0...v1.8.1",
      "",
    ].join("\n"),
  );
});

test("an image built from a main push carries the version its release gives the commit, not package.json", () => {
  const release = planRelease({
    previousTag: "v1.1.1",
    fallbackVersion: "1.1.1",
    commits: [{ subject: "fix: x (#3)", files: code }],
  });
  assert.equal(imageVersion({ previousTag: "v1.1.1", headTagged: false, fallbackVersion: "1.1.1", plan: release }), "1.1.2");
  assert.equal(
    imageVersion({ previousTag: "v1.1.2", headTagged: true, fallbackVersion: "1.1.1", plan: { release: false } }),
    "1.1.2",
  );
  assert.equal(
    imageVersion({ previousTag: "v1.1.2", headTagged: false, fallbackVersion: "1.1.1", plan: { release: false } }),
    "1.1.2",
  );
  assert.equal(
    imageVersion({ previousTag: null, headTagged: false, fallbackVersion: "1.1.1", plan: { release: false } }),
    "1.1.1",
  );
});

test("no release without a product change, and the package version starts the first release", () => {
  assert.deepEqual(
    planRelease({
      previousTag: "v1.1.1",
      fallbackVersion: "1.1.1",
      commits: [{ subject: "feat(seo): daily (#1)", files: ["content/blog/en/x.mdx"] }],
    }),
    { release: false },
  );
  assert.equal(
    planRelease({ previousTag: null, fallbackVersion: "1.1.1", commits: [{ subject: "fix: x (#2)", files: code }] })
      .tag,
    "v1.1.2",
  );
});
