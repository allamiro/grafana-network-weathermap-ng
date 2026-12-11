#!/usr/bin/env bash
# Records src/test/upgrade-corpus/baseline.json from a release (#559):
#
#   npm run upgrade-corpus:record -- v1.7.2
#
# Checks <ref> out into a temporary worktree, puts THIS checkout's corpus,
# harness and test into it, and runs the test there in record mode with this
# checkout's node_modules. The baseline is then the release's plugin code
# drawing the corpus with today's dependencies, so a dependency bump never
# shows up as a difference. Re-record when a release ships, in a commit of
# its own, and remove the CHANGES entries in src/test/upgradeCorpusSuite.tsx that
# the new release made.
#
# The harness needs a release whose panel, editor and export form live where
# they do today (src/WeathermapPanel.tsx, src/forms/): v1.0.0 and later.
set -euo pipefail

REF=${1:?usage: npm run upgrade-corpus:record -- <tag or commit>}
ROOT=$(git rev-parse --show-toplevel)
CORPUS=$ROOT/src/test/upgrade-corpus
WT=$(mktemp -d "${TMPDIR:-/tmp}/upgrade-corpus-XXXXXX")

cleanup() {
  git -C "$ROOT" worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"
}
trap cleanup EXIT

git -C "$ROOT" rev-parse --verify --quiet "$REF^{commit}" >/dev/null || {
  echo "upgrade-corpus: unknown ref $REF (git fetch --tags?)" >&2
  exit 2
}
git -C "$ROOT" worktree add --quiet --detach "$WT" "$REF"

rm -rf "$WT/src/test/upgrade-corpus"
mkdir -p "$WT/src/test"
cp -R "$CORPUS" "$WT/src/test/"
cp "$ROOT"/src/test/upgradeCorpus*.ts* "$WT/src/test/"
cp "$ROOT"/src/upgradeCorpus.*.test.tsx "$WT/src/"
ln -s "$ROOT/node_modules" "$WT/node_modules"

# Each shard writes $OUT.<n>; merge them into one baseline.
OUT=$WT/upgrade-corpus-baseline
(cd "$WT" && UPGRADE_CORPUS_RECORD="$OUT" UPGRADE_CORPUS_REF="$REF" npx jest --ci src/upgradeCorpus)
node -e '
const fs = require("fs");
const path = require("path");
const [out, dest, ref, manifest] = process.argv.slice(1);
const dir = path.dirname(out);
const parts = fs.readdirSync(dir).filter((f) => f.startsWith(path.basename(out) + "."));
const results = {};
parts.forEach((f) => Object.assign(results, JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).results));
const expected = JSON.parse(fs.readFileSync(manifest, "utf8")).length;
if (Object.keys(results).length !== expected) {
  console.error(`upgrade-corpus: recorded ${Object.keys(results).length} of ${expected} maps; baseline not written`);
  process.exit(1);
}
const sorted = Object.fromEntries(Object.keys(results).sort().map((id) => [id, results[id]]));
fs.writeFileSync(dest, JSON.stringify({ ref, results: sorted }, null, 2) + "\n");
' "$OUT" "$CORPUS/baseline.json" "$REF" "$CORPUS/manifest.json"
npx prettier --write "$CORPUS/baseline.json" >/dev/null
echo "upgrade-corpus: recorded $CORPUS/baseline.json from $REF"
