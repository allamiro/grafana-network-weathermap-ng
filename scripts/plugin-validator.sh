#!/usr/bin/env bash
# Runs Grafana's plugin validator (github.com/grafana/plugin-validator), the
# check the plugin catalog runs on every submission, on a packaged plugin zip
# and this checkout's source, and fails on any error or warning it reports.
#
#   scripts/plugin-validator.sh [--allow <rule>]... <plugin.zip>
#
# --allow <rule> lets a finding through by its rule name (the validator's
# "Name", e.g. unsigned-plugin). The workflows list theirs and say why.
#
# The source is `git archive HEAD`: the tracked files at this commit, what the
# catalog downloads from the release tag, without node_modules or build output.
#
# One finding is judged rather than failed outright. The validator runs
# govulncheck over the source with its own Go (its image sets
# GOTOOLCHAIN=local, so a go.mod's toolchain line doesn't change it). When
# that Go is older than a standard-library fix, it reports the advisory
# against our code even though we build with the fixed Go: 1.8.2 pins
# go1.27.5 for the demo exporter, and the validator on Go 1.27.4 still
# reports GO-2026-7038 and GO-2026-7052. So a govulncheck finding whose only
# cause is the validator's Go, while scripts/check-go-vulns.sh passes (our
# pin is the newest Go and govulncheck is clean with it), is a ::warning::
# naming the validator's Go and the advisories, not a failure. Any other
# govulncheck finding, or a failing check-go-vulns.sh, fails.
#
# Needs docker, git, jq; and go and curl for check-go-vulns.sh. The image is
# linux/amd64 only. VALIDATOR_IMAGE overrides the image (default: latest, as
# the catalog runs the current validator).
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=${VALIDATOR_IMAGE:-grafana/plugin-validator-cli:latest}
allow=()
while [ $# -gt 1 ]; do
  case "$1" in
    --allow) allow+=("$2"); shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ $# -eq 1 ] && [ -f "$1" ] || { echo "usage: $0 [--allow <rule>]... <plugin.zip>" >&2; exit 2; }
zip=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/source"
git archive HEAD | tar -x -C "$work/source"

docker pull --quiet --platform linux/amd64 "$IMAGE" > /dev/null
echo "Validator image: $(docker image inspect --format '{{index .RepoDigests 0}}' "$IMAGE")"
validator_go=$(docker run --rm --platform linux/amd64 --entrypoint go "$IMAGE" env GOVERSION)
echo "Validator Go: $validator_go"

# The validator's own exit code only says it ran: without -strict a warning
# exits 0. The findings decide.
docker run --rm --platform linux/amd64 \
  -v "$zip:/archive.zip:ro" -v "$work/source:/source_code:ro" \
  "$IMAGE" -jsonOutput -sourceCodeUri file:///source_code /archive.zip \
  > "$work/report.json" 2> "$work/log.txt" || true
if ! jq -e '."plugin-validator"' "$work/report.json" > /dev/null 2>&1; then
  echo "::error::the plugin validator did not produce a report"
  tail -50 "$work/log.txt"
  cat "$work/report.json"
  exit 1
fi
jq . "$work/report.json"

# One line per error or warning: analyzer, rule, severity, title, detail,
# split by the unit separator (a tab would let an empty field collapse).
jq -r '."plugin-validator" | to_entries[] | .key as $a | .value[]
  | select(.Severity == "error" or .Severity == "warning")
  | [$a, .Name, .Severity, .Title, (.Detail | gsub("\n"; " "))] | join("\u001f")' \
  "$work/report.json" > "$work/findings.txt"

go_vulns_ok=""
status=0
while IFS=$'\x1f' read -r analyzer rule severity title detail; do
  for a in "${allow[@]+"${allow[@]}"}"; do
    if [ "$rule" = "$a" ]; then
      echo "Allowed: $rule ($title)"
      continue 2
    fi
  done
  if [ "$rule" = "govulncheck-issue-found" ] &&
    [[ $detail =~ ^Update\ Go\ toolchain\ to\ ([0-9.]+)\ or\ later\ \((GO-[0-9]+-[0-9]+(,\ GO-[0-9]+-[0-9]+)*)\)\ +Run ]]; then
    fixed_in=go${BASH_REMATCH[1]}
    advisories=${BASH_REMATCH[2]}
    # Explained by the validator's Go when that Go predates the fix, and our
    # own check (pin = newest Go, govulncheck clean with it) passes.
    older=$(printf '%s\n%s\n' "$validator_go" "$fixed_in" | sort -V | head -1)
    if [ "$older" = "$validator_go" ] && [ "$validator_go" != "$fixed_in" ]; then
      if [ -z "$go_vulns_ok" ]; then
        if scripts/check-go-vulns.sh < /dev/null; then go_vulns_ok=yes; else go_vulns_ok=no; fi
      fi
      if [ "$go_vulns_ok" = yes ]; then
        echo "::warning::plugin validator: $title ($advisories). Its own Go is $validator_go; these are fixed in $fixed_in, which our toolchain pin uses, and scripts/check-go-vulns.sh is clean with it. The catalog review will show this warning until Grafana's validator image moves to $fixed_in or later."
        continue
      fi
    fi
  fi
  echo "::error::plugin validator $severity [$analyzer/$rule]: $title — $detail"
  status=1
done < "$work/findings.txt"

if [ "$status" -eq 0 ]; then
  echo "Plugin validator: no errors or warnings that block a release."
fi
exit $status
