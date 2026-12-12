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
# The repository has no Go code (the demo exporter is Node since 1.8.4), so
# the validator's govulncheck has no module to scan; any govulncheck finding
# fails like every other finding.
#
# Needs docker, git and jq. The image is linux/amd64 only. VALIDATOR_IMAGE
# overrides the image (default: latest, as the catalog runs the current
# validator).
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

status=0
while IFS=$'\x1f' read -r analyzer rule severity title detail; do
  for a in "${allow[@]+"${allow[@]}"}"; do
    if [ "$rule" = "$a" ]; then
      echo "Allowed: $rule ($title)"
      continue 2
    fi
  done
  echo "::error::plugin validator $severity [$analyzer/$rule]: $title — $detail"
  status=1
done < "$work/findings.txt"

if [ "$status" -eq 0 ]; then
  echo "Plugin validator: no errors or warnings that block a release."
fi
exit $status
