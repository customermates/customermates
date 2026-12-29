# Contributing to Customermates

Thanks for considering contributing to Customermates!

Please make sure to go through the [documentation](https://customermates.com/docs) before. How the codebase is structured, built and shipped is described in the [engineering documentation](../docs/engineering/README.md). Before you write code, read [Patterns](../docs/engineering/patterns.md): it names one file to copy for each recurring question.

## How to Contribute

1. **Fork the Repository:** Click on the 'Fork' button in the upper right corner of the repository's GitHub page. This will create a copy of the repository in your GitHub account.

2. **Clone the Repository:** Clone your forked repository to your local machine using `git clone`.

   ```shell
   git clone https://github.com/<your-username>/customermates.git
   cd customermates
   ```

3. **Create a New Branch:** Create a conventional branch from the latest `main` instead of working directly on `main`.

   ```shell
   git checkout main
   git pull --ff-only
   git checkout -b feat/your-change
   ```

4. **Make Changes:** Make your desired changes and ensure that your code adheres to Customermates' coding standards.

5. **Test Locally:** Test your changes locally to ensure they work as expected.

6. **Commit Changes:** Commit your changes using a Conventional Commit header.

   ```shell
   git commit -m "feat(contacts): import contacts from a csv file"
   ```

7. **Push Changes:** Push your changes to your forked repository.

   ```shell
   git push origin your-branch-name
   ```

8. **Create a Pull Request:** Open a pull request against `main` in the Customermates repository. Use a Conventional Commit header as the pull-request title and fill in every required description section. A pull request can only be merged once every contributor has signed the [Contributor License Agreement](./CLA.md); see the next section.

9. **Code Review:** Your pull request runs the automated checks and is reviewed by a Code Owner.

10. **Merge:** Once the checks pass and the review is approved, the pull request is squash-merged into `main` and its branch is deleted automatically.

### Preview deployments

Vercel builds a preview only for pull requests with the `preview` label; every other push skips the build. Add the label when someone has to review the change in a browser: the preview starts right away and is rebuilt on every later push while the label stays. Remove the label once that review is done. A maintainer can also start one for any branch with the **Preview deployment** workflow. Merges to `main` build production only; the demo is rebuilt from `main` every night by the **Demo reseed** workflow, which can also be run by hand.

## Branch Policy

Customermates uses a main-only integration model:

- `main` is the only long-lived branch for code and always holds the latest stable state. There is no integration or release branch. The `cla-signatures` branch holds only the list of signed contributor agreements and is written only by the CLA check.
- Every change arrives through a pull request that targets `main`. Direct pushes, force pushes, and branch deletion are blocked for everyone.
- Pull requests are squash-merged, and the branch is deleted automatically afterwards.

Branch names use `<type>/<lowercase-kebab-case-description>`, for example `feat/contact-import`, `fix/oauth-callback`, or `sandbox/customer-demo`. The permitted types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`, and `test`, plus `sandbox` for throwaway exploration.

## Commit, Title, and Description Conventions

Commit headers and the pull-request title both use the Conventional Commit format:

```text
type(scope): short summary
type: short summary
```

Examples:

- `feat(auth): add reset password token validation`
- `fix(api): handle missing webhook signature`
- `docs: update self-hosting setup instructions`

The header is at most 100 characters, the scope is lowercase, the summary starts in lowercase, and it carries no trailing period. If you add a commit body or footer, separate it from the subject with a blank line.

Every pull-request description must contain these sections, in this order:

```text
## Summary
## Context
## Validation
## Impact and rollback
```

The organization pull-request template pre-fills them, so open the pull request and replace the guidance text.

Because every pull request is squash-merged, avoid updating your branch with a merge commit: the generated `Merge branch main into …` header does not satisfy the convention. Rebase onto `main` instead.

### Releases

The pull-request title decides the release. After each merge to `main`, the **Release** workflow tags the merge commit with the next version and publishes a GitHub release with notes built from the merged titles:

- `fix` and `perf` raise the patch version, `feat` the minor version, and a `!` after the type or scope, or a `BREAKING CHANGE:` line, the major version.
- No release for the scope `seo`, for `build`, `chore`, `ci`, `docs`, `refactor`, `revert`, `style` or `test`, or for a merge that changes only content pages under `content/`.
- A `Reported-by: <name or @handle>` line in the pull-request description lists the change under **Security** with that credit.
- A merge from the private fork of a security advisory, which GitHub titles `Merge commit from fork`, counts as a `fix` and is listed under **Security**.

The version lives only in the `vX.Y.Z` tag; no commit is pushed to `main`. The tag builds the image `ghcr.io/customermates/customermates:X.Y.Z` (also `X.Y`), with the version written into the image's `package.json`. Every merge to `main` still publishes `main` and `latest`, so the merge that a release tags has already moved `latest`. That image carries the version the release gives its commit (or the last release, when the merge makes none), computed by `.github/scripts/release-plan.mjs --image-version`, so `latest` and the release tag report the same version.

A security fix is prepared in the private fork of its GitHub security advisory, not in a public branch. No check runs in that fork, so a maintainer runs `yarn verify:full --browsers vm` on it before the merge (see [The full end-to-end gate](../docs/engineering/verifying-a-change.md#the-full-end-to-end-gate)). The organization rule `integrity` asks for checks that never run in the private fork, and nobody can bypass it, so the merge button there stays blocked. The verified commit reaches `main` through a public pull request that is opened and merged in one go: an organization administrator takes this repository out of the rule, pushes the branch, opens the pull request, merges it at once and puts the repository back, also when the merge fails. Nothing checks then that the branch is current, so the verified commit already contains the latest `main`. The rule also protects other repositories, so it is not switched off as a whole. The release workflow sees an ordinary merge there, so the pull request has a `fix:` title and a `Reported-by:` line. The fix becomes public with that merge and its release, and the advisory is published with that release as its patched version.

On the hosted app, Skew Protection keeps older deployments answering open pages for up to 12 hours. As soon as the deployment with a security fix is live, a maintainer sets the Skew Protection Threshold on it in Vercel, so that no older deployment answers any more.

Right after a release with an advisory, a maintainer edits its notes so that they have a **Security** section that links the advisory, as in [v1.1.1](https://github.com/customermates/customermates/releases/tag/v1.1.1). The workflow writes that section only for a change with a `Reported-by:` line or a merge from an advisory's private fork, and never the link. For such a merge the reporter is missing too, because the description of a pull request in that fork does not reach `main`.

Two one-click catalogues install a version that is pinned in their own repository: [Dokploy](https://github.com/Dokploy/templates/tree/canary/blueprints/customermates) and [Easypanel](https://github.com/easypanel-io/templates/tree/main/templates/customermates). A release here does not change it. On the day a security fix is released, a maintainer opens a pull request in each of them that raises the version, says that it is a security update and links the release notes, without details of the fix, and follows it until it is merged.

### Automatic Validation

Formatting is checked for you: local commit linting enforces the commit header, and the shared `repository-policy` check re-validates the branch name, every commit header, the pull-request title, and the required description sections on each pull request. A pull request cannot merge until that check and the repository CI both pass.

## Review and Approval

Reviews follow the Code Owners listed in [CODEOWNERS](./CODEOWNERS):

- A pull request from an external contributor, or from anyone who is not a Code Owner, requires an approving review from a Code Owner.
- A Code Owner does not need a second person to approve their own pull request.
- In every case, all CI and policy checks still apply, and no one can merge a pull request whose checks are failing or whose conversations are unresolved. The one exception is a security fix, as described under [Releases](#releases).

## Contributor License Agreement

Contributing needs a signed Contributor License Agreement. It is the plain-English agreement from Indie Open Source, a few sentences long, and you sign it with one comment. The full text is in [CLA.md](./CLA.md). It gives Customermates permission to license your contribution on any terms, and it means you are not liable for your contribution.

Once a pull request is opened, an automated check named "CLA Check" leaves a comment that lists everyone who has not signed yet. Sign by replying with the sentence the comment asks for, `I have read the CLA Document and I hereby sign the CLA`. The check records your GitHub account on the `cla-signatures` branch, so you sign once for every later pull request. Comment `recheck` to run the check again. The pull request can only be merged once the check passes.

## Licence of your contribution

When you contribute code to a repository that carries a licence notice, you license the code under the same terms. Code outside `ee/` is under the [Sustainable Use License](../LICENSE.md). Code in `ee/` is under the [Customermates Enterprise License](../ee/LICENSE.md). Read [LICENSING.md](../LICENSING.md) for what each licence allows.

Outside patches to `ee/` are accepted only under Section 2 of `ee/LICENSE.md` and the Contributor License Agreement. A patch to `ee/` may be used in production only with an enterprise licence, and the same goes for the patch after it is merged.

## Community PR Guidelines

- We read and review every pull request by hand. A contribution should be worth more to the project than the time it takes to review it.
- A bug-fix pull request describes the problem and how to reproduce it, so the problem can be confirmed and tracked. One without a description of the problem is returned.
- A feature pull request that arrives without a prior discussion is closed with a pointer to the contact options. Talk to us first, through [customermates.com](https://customermates.com).
- Pull requests must include tests that fail without the change.
- Keep a pull request to about 1,000 added lines. Split bigger changes. This guideline is for outside contributions; maintainers may combine related work in fewer, larger pull requests.
- Write the description in your own words. AI-assisted work is welcome when you own every line of it and can explain it.
- A pull request with no real description, and one that only fixes a typo, is closed.
- Please answer requested changes within 14 days. A pull request with no response or update in that time is closed.

## In-house areas

The Customermates team handles changes to these areas itself. Contact us before you start work on them:

- identity and access: sign-in, sessions, API keys, roles and permissions, and the tenant boundary
- billing, subscriptions and entitlements, including everything under `ee/subscription` and `core/commercial`
- the licence files, notices and the trademark policy
- everything under `ee/`, except patches as described above

## Reporting Issues

GitHub issue tracking is disabled on this repository. If you face a problem or have a suggestion, please use the contact options at [customermates.com](https://customermates.com) and provide as much detail as possible. Suspected security vulnerabilities go through private vulnerability reporting on the repository's Security tab, as described in the [security policy](./SECURITY.md), never through a public channel.
