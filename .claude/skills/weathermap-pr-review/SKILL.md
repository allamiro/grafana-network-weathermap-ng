---
name: weathermap-pr-review
description: Review, fix up and land pull requests on the Network Weathermap plugin repo, including contributor PRs from forks, the cubic AI review threads, stacked PRs and failing Grafana API compatibility checks. Use this whenever the user asks to review a PR, "address the AI review", "resolve the review comments", "approve the CI", "land/merge #N", "rebase the stacked PR", or to continue work on an open PR or the issue it fixes.
---

# Reviewing and landing PRs

Repo: `allamiro/grafana-network-weathermap-ng`, default branch `main`, squash merges only, **one commit per PR** (section 7). The user is the maintainer (`allamiro`). Never add `Co-Authored-By: Claude` or any AI attribution to commits, squash merges or PR bodies.

## 1. Get the full picture first

```bash
gh pr view N --json title,body,state,isDraft,mergeable,maintainerCanModify,headRefName,headRepositoryOwner,commits \
  --jq '{title,state,isDraft,mergeable,maintainerCanModify,headRefName,owner:.headRepositoryOwner.login}'
REVIEWED_SHA=$(gh pr view N --json headRefOid --jq .headRefOid)   # record it with the diff you read
gh pr diff N
gh pr checks N
```

Review threads (inline comments, resolved state) are only in GraphQL:

```bash
gh api graphql -F n=N -f query='query($n:Int!){repository(owner:"allamiro",name:"grafana-network-weathermap-ng"){pullRequest(number:$n){
  headRefOid
  reviewThreads(first:100){pageInfo{hasNextPage endCursor} nodes{id isResolved path line comments(first:10){nodes{databaseId author{login} body}}}}
  reviews(last:50){nodes{author{login} state body commit{oid}}}}}}'
```

If `hasNextPage` is true, fetch the rest with `reviewThreads(first:100, after:"<endCursor>")` before deciding nothing is unresolved.

Also read the linked issue (`gh issue view`). Fixes here often have a wider impact than the title says, and the release notes need it.

## 2. Reproduce the verification locally

```bash
git status --short          # commit or stash your own work first: the steps below overwrite files
git fetch origin main       # current base for the fails-on-main check below
gh pr checkout N --force    # works for forks; --force resets an existing local branch after a contributor force-push
npm run typecheck && npm run lint && npm run test:ci
npx prettier --check <changed files>    # not the whole tree: other files have pre-existing drift
```

If jest reports `jest-environment-jsdom cannot be found`, `node_modules` is missing: run `npm ci`, then `npx patch-package` (the `brace-expansion` patch in `patches/` must apply, and npm may block the postinstall).

For a bug fix, prove the PR's tests catch the bug. Put the old version of the fixed file back and expect failures:

```bash
git diff --quiet HEAD -- src/path/Fixed.tsx || { echo "commit or stash changes to it first"; exit 1; }  # staged changes count too
git fetch origin main                                                      # test against the current base
git checkout origin/main -- src/path/Fixed.tsx && npx jest <new tests>   # should FAIL
git checkout HEAD -- src/path/Fixed.tsx                                   # restore
```

A test that passes on both is not a regression test. Say so in the review. The `weathermap-regression-tests` skill covers writing ones that do fail.

**Fit the verification to the change.** Check what the PR touches first (`git diff --stat origin/main...HEAD`). A PR that only changes `testing/`, scripts, CI or docs doesn't need the local unit and corpus runs or a screenshot review; run the check aimed at what it changes (a docs build, the data-source check, an output comparison) and rely on CI for the rest. Say what you skipped and why. See `weathermap-release` section 1a.

**Before and after screenshots for anything that can move a label or change what is drawn.** Capture the same maps on the build before the change (`main` or the last release) and on the exact head being merged, in your own containers with the same demo data, dark and light, at 900 and 1440 px, and look at every pair yourself: labels on the right link and in the right order, nothing on a node, another label or a line, visuals intact. Read every port label and value label position from the DOM on both builds as well and list what moved; a label that moved and is not part of the change is a bug. An agent's screenshots or a passing overlap test do not replace this, and a rebase or review fix means retaking them. Post the pairs and the list on the PR.

**How the before and after goes into the PR.** The images live on the orphan `screenshots` branch, never in the PR's own commit:

```bash
git fetch origin screenshots && git worktree add --no-checkout <dir> origin/screenshots && cd <dir>
git sparse-checkout set --no-cone /prs/<N>/ && git reset -q && git sparse-checkout reapply
[ -z "$(git status --short)" ] || { echo "index not filled: a commit now would delete the other screenshots"; exit 1; }
mkdir -p prs/<N> && cp <pairs> prs/<N>/ && git add --sparse prs/<N> && git commit -m "screenshots: PR <N> before and after"
git push origin HEAD:screenshots && SHA=$(git rev-parse HEAD)
# link each image by that SHA, so later pushes to the branch can't change what the PR shows:
# ![wan-utilization 1440 dark](https://github.com/allamiro/grafana-network-weathermap-ng/blob/$SHA/prs/<N>/<file>.png?raw=true)
```

Make each image one side-by-side pair captioned `before (main)` and `after (PR N)` (`montage -label … -tile 2x1`), plus a close-up of every spot that changed. The PR comment (and a "Before and after" section in the body) has the pairs, the DOM list of what moved, and one line per map saying what a user sees differently, or "unchanged". Retaken pairs after a rebase or review fix go in a new comment naming the new head SHA.

**The editor side too.** When a change touches an option, a default, a migration or anything the panel does automatically, take before and after of the panel editor as well: the option's field, its default, its description, and what a saved dashboard holds after loading (export the panel JSON on both builds and diff `options`). A migration must leave a saved dashboard drawing the same unless the change is meant to alter it, and then the PR says so. Add a "What a user sees change" section to the body: in the editor, and on the map.

**Better Design checks on the rendered panel.** For a change that alters what is drawn or the editor, run Better Design's `inspect-spacing` on captures of the rendered panel (and the editor, when it changed) on both builds, `get-review-rules` once for the scope, and `check-comprehension` on any new user-facing wording (option names, descriptions, messages). Fix every critical or serious finding the change introduced before merging. One that is on `main` too goes on the tracking issue as a to-do. Say in the PR which checks ran and what they found.

## 3. CI on fork PRs

- **`action_required` runs:** fork workflows wait for maintainer approval. Look at the diff before approving: approved runs execute the contributor's code. Be suspicious of changes to `.github/workflows/`, `package.json` scripts, `scripts/` or `.config/`. Then:
  approve only the runs for the exact commit you reviewed. Another fork can use the same branch name, so don't select runs by branch:

  ```bash
  # REVIEWED_SHA is the head recorded in step 1, next to the diff you read. Don't re-query it here.
  [[ "$REVIEWED_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "no reviewed SHA recorded"; exit 1; }
  CURRENT=$(gh pr view N --json headRefOid --jq .headRefOid) || { echo "could not read the PR head"; exit 1; }
  [ "$CURRENT" = "$REVIEWED_SHA" ] || { echo "head moved: review the new commits first"; exit 1; }
  for RID in $(gh run list --commit "$REVIEWED_SHA" --status action_required --json databaseId --jq '.[].databaseId'); do
    gh api -X POST repos/allamiro/grafana-network-weathermap-ng/actions/runs/$RID/approve
  done
  ```

  The runs are pinned to the commit you reviewed, so a push that lands after you checked still waits for its own approval.
- **"Check Grafana API compatibility (latest)" fails with `Resource not accessible by integration`:** that's the Levitate sticky-comment step being denied a fork token, not an incompatibility. #379 fixed it on `main`, so a branch based before #379 shows it. Bring the branch up to date with `gh pr update-branch N` (needs `maintainerCanModify`), then approve the new runs.
- **The Grafana 11.0.0 / 12.0.0 / 13.1.0 API checks** are real and blocking: the plugin supports `>=11.0.0`. Read the Levitate output, don't bypass it.
- To wait without polling: `gh pr checks N --watch --interval 20` in the background.

## 4. The cubic AI review

`cubic-dev-ai` posts each finding as an inline review thread with a priority (P1–P3) and often a `suggestion` block. Over REST its login is `cubic-dev-ai[bot]`. Treat each finding as a claim to check, not an order:

1. Decide whether it's valid by reading the code it points at. cubic is often right about tests that pass vacuously and about bare `#123` refs in docs, and sometimes wrong about intent.
2. **Valid:** fix it in a commit, push, then reply on the thread with what changed and the short SHA.
   **Not valid / out of scope:** reply with the concrete reason (and open a follow-up issue if it's real but belongs elsewhere).
3. Resolve the thread either way.

```bash
# reply (comment id = databaseId of the thread's first comment)
gh api -X POST repos/allamiro/grafana-network-weathermap-ng/pulls/N/comments/<comment-id>/replies \
  -f body="Fixed in abc1234: <what changed>."
# resolve (thread id = PRRT_... from the GraphQL query)
gh api graphql -f query='mutation{resolveReviewThread(input:{threadId:"PRRT_..."}){thread{isResolved}}}'
```

After pushing, wait for cubic's re-review on the new head commit: the `cubic · AI code reviewer` check goes from pending to pass, and a review **by `cubic-dev-ai`** appears whose `commit.oid` equals `headRefOid`. Filter by author: every thread reply you post also shows up as a review under the maintainer's name. A "No issues found" review on an older commit says nothing about your latest push. "All reported issues were addressed" or "No issues found" *on the current head* is the signal to continue. Other AI reviewers (e.g. Codex, `codex-code-review-finding` threads) may post too: treat their threads the same way. Re-run the GraphQL query and confirm no unresolved threads remain.

Patterns seen in practice:

- **Reviews often land on an older commit.** A thread about something already fixed gets a reply naming the commit that fixed it, then gets resolved; don't re-fix it.
- **cubic and Codex frequently flag the same issue.** Fix once and reply on each thread.
- **Every push re-runs CI (≈5 min) and both reviewers.** Batch every valid fix from a review round into one push, folded into the PR's single commit (section 7).
- **When a test is part of the fix, prove it.** Reintroduce the bug the reviewer described and confirm the new test fails (see `weathermap-regression-tests`), then say so in the reply.
- **The user wants every AI thread handled** (fixed or answered with a reason, replied to, resolved) before merging. Auto-merge doesn't wait for threads, so handle them first.

## 5. Reviewing a contributor's PR

Thank them, then be concrete:

- **What I verified:** say the test fails on `main` and passes on the branch, name the root cause, and confirm typecheck/lint/suite pass.
- **Wider impact:** if the bug affects more than the PR says, file an issue and ask for `Closes #N` in the description.
- **Requested changes:** numbered, small, with inline `suggestion` blocks so they can apply them in one click.

If they've gone quiet and `maintainerCanModify` is true, you may push small agreed fixes to their branch: `git push https://github.com/<owner>/<repo>.git HEAD:<headRefName>`. Say so in a comment.

Approve with `gh pr review N --approve --body ...` once every requested change is in and CI is green. That replaces an earlier "changes requested" review.

## 6. Merging

```bash
gh pr merge N --squash --subject "<PR title> (#N)" --body "<short summary, no co-author trailers>"
```

- Pass `--body` explicitly. Without it GitHub copies every branch commit's `Co-authored-by:` trailer, including AI ones, into the squash commit on `main`.
- Check the PR is one commit first: `gh pr view N --json commits --jq '.commits|length'` must print `1` for a branch in this repo. If it doesn't, squash it (section 7) and let CI run on the new head.
- Add `--delete-branch` for branches in this repo, not for forks.
- `Closes #N` in the PR body closes the issue on merge. The repo still comments on the issue with the release link once it ships (see `weathermap-release`).
- Merging is outward-facing: merge only when the user has asked you to land it.

## 7. Staging and committing safely

**One commit per PR, on the branch and on `main`.** `main` takes squash merges only, so every PR lands as one commit. Keep PR branches in this repo at one commit too, so the PR page shows exactly what will land:

```bash
# fold a review fix or follow-up into the PR's commit
OLD=$(git rev-parse HEAD)
git add <changed paths> && git commit --amend --no-edit
git push --force-with-lease=<branch>:"$OLD" origin <branch>

# a branch that already has several commits: squash, and push only if the files are unchanged
OLD=$(git rev-parse HEAD); git fetch origin main
git reset --soft "$(git merge-base HEAD origin/main)" && git commit -m "<PR title>"
[ "$(git rev-parse HEAD^{tree})" = "$(git rev-parse "$OLD^{tree}")" ] \
  && git push --force-with-lease=<branch>:"$OLD" origin <branch>
```

Two exceptions:

- **Fork branches.** A contributor's branch may carry several commits. Don't squash or amend it: the squash merge still makes it one commit on `main`. The only rewrite there is the stacked-PR rebase in section 9, when they allow maintainer edits.
- **Stacked PRs.** While PR A is unmerged, PR B's branch carries A's commit as well as its own. Keep B's own part to one commit; once A merges, the section 9 rebase leaves B with just that one.

Stage files by explicit path, never with `git add -A`/`git add .`, and check `git diff --cached --stat` before committing. A stray directory once slipped into a release commit that way. When you notice something like that, take it out of the PR's commit (`git rm -r --cached <dir>`, `git commit --amend --no-edit`) and force-push with the lease as above.

**Skill changes go in their own pull request.** Changes to `.claude/skills/` and its mirror for another tool, `.agents/skills/`, are committed like any other docs change: a `docs(skills): …` PR of their own, never mixed into a fix or release PR, and with no AI attribution. The two copies differ only in the attribution line near the top, which names Codex instead of Claude. Edit the `.claude` copy, regenerate the other, and check that the attribution line is the only difference:

```bash
sed '1,12 s/By: Claude/By: Codex/' .claude/skills/<name>/SKILL.md > .agents/skills/<name>/SKILL.md
diff .claude/skills/<name>/SKILL.md .agents/skills/<name>/SKILL.md   # one changed line
```

Two side effects to know:

- **Switching branches** with `git checkout` deletes files the *old* branch tracked and the new one doesn't. That is how the `.agents/` folder vanished from the working tree; it had to be restored from the commit with `git restore --source=<sha> --worktree -- .agents`. A background job that runs `git checkout main` will do the same, so make edits for another branch in a separate worktree (`git worktree add`).
- **Force-push only a PR branch you may rewrite:** your own branch in this repo, or a contributor's branch for the section 9 rebase when they allow maintainer edits. Always use `--force-with-lease` naming the old head. Never force-push `main` (the ruleset rejects it) or a tag. To pick up a newer `main` or resolve a conflict, run `git fetch origin main`, rebase the PR's one commit onto `origin/main`, and force-push with the lease. Merging `origin/main` into the branch adds a merge commit, so don't.

## 8. Dependabot PRs

`main` auto-merges Dependabot updates once every check on the pull request has passed, not only the required ones (`.github/workflows/dependabot-auto-merge.yml`, since 1.8.7: the job waits for every other check and for every other workflow run on the commit, and stops with a comment if one failed or was cancelled; a red "Enable auto-merge" check on a Dependabot PR means exactly that). Patch and minor updates, security fixes included, qualify, and so do npm **direct-development-dependency** majors. Every other major gets a comment and waits, including a security fix that needs a major: shipped npm dependencies, Go exporter modules and GitHub Actions. The `main` ruleset requires Test, the Grafana 11.0.0/12.0.0/13.1.0 API checks, and **E2E result**; the plugin validator can't be made required because its workflow is path-filtered.

When many Dependabot PRs pile up, especially majors that need code changes, don't merge them one by one. Each merge makes the others rebase and re-run CI, about 5 minutes each in sequence. Instead:

1. Collect the target versions: `git fetch origin <branch> && git diff origin/main...origin/<branch> -- package.json` for each PR (a fresh clone doesn't have new Dependabot branches yet).
2. Apply them all on one branch, fix what breaks, and run CI once.
3. Dependabot closes its own PRs once `main` has those versions, so nothing needs closing by hand. Closing them via `gh pr close` may be blocked by the permission checks anyway.

Lockfile, override and vendoring rules are in `weathermap-dependencies`.

## 9. Stacked PRs

When PR B is built on PR A's commits and A is squash-merged, B's branch still carries A's original commits. Replay only B's own commits:

```bash
git fetch origin
git checkout B-branch
git rebase --onto origin/main <last commit of A on B's branch>
git diff --stat origin/main..HEAD          # should show only B's files
npm run test:ci
gh pr ready N                               # if it was a draft waiting on A
```

If B is a branch in this repo and still has more than one commit of its own, squash it as in section 7 before pushing.

Push to the repository that owns B's head branch. For a fork that's the contributor's repo, not `origin` (needs `maintainerCanModify`):

```bash
read OWNER REPO BRANCH OLD < <(gh pr view N --json headRepositoryOwner,headRepository,headRefName,headRefOid \
  --jq '"\(.headRepositoryOwner.login) \(.headRepository.name) \(.headRefName) \(.headRefOid)"')
git push --force-with-lease="$BRANCH:$OLD" "https://github.com/$OWNER/$REPO.git" "HEAD:$BRANCH"
```

The explicit `$BRANCH:$OLD` lease matters: with a URL instead of a remote there's no tracking ref, so a bare `--force-with-lease` can't protect commits the contributor pushed in the meantime.

Update B's description to drop the "stacked on" note, so reviewers don't follow stale instructions.

## Before reporting done

Say what you verified locally (with test counts), which threads you fixed and which you answered (and why), the CI state on the final head commit, the link to the before and after comment on the PR (and the editor pairs and Better Design results when they apply), the mutation table, and whether anything is merged or still waiting on the user.
