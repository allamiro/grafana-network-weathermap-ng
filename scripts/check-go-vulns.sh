#!/usr/bin/env bash
# Go vulnerability check for every Go module in the repo (today only the demo
# exporter in testing/exporter).
#
# The Grafana plugin catalog validator runs govulncheck over the whole source
# tree, test stack included, with its own Go toolchain. It flagged 1.8.1
# (GO-2026-7038, GO-2026-7052): the exporter pinned go1.26.6 while the
# validator ran an unpatched Go 1.27. Go switches to a module's pinned
# toolchain only when the pin is newer than the Go it runs, so for every
# validator to scan with a patched standard library the pin must be the
# newest Go release, and govulncheck must be clean with it.
#
# Checks, per go.mod:
#   1. its `toolchain` line is the newest Go release (go.dev/dl);
#   2. a golang Docker image next to it builds with that same version;
#   3. govulncheck finds nothing with that toolchain.
#
# Needs go, curl and jq. Run from anywhere: scripts/check-go-vulns.sh
set -euo pipefail
cd "$(dirname "$0")/.."

GOVULNCHECK_VERSION=v1.11.0
latest=$(curl -fsSL 'https://go.dev/dl/?mode=json' | jq -r '.[0].version')
[ -n "$latest" ] || { echo "could not read the newest Go release from go.dev"; exit 1; }
echo "Newest Go release: $latest"

status=0
mods=$(git ls-files '*go.mod')
[ -n "$mods" ] || { echo "No Go modules."; exit 0; }

for mod in $mods; do
  dir=$(dirname "$mod")
  pin=$(awk '$1 == "toolchain" { print $2 }' "$mod")
  echo "== $dir (toolchain ${pin:-unset})"

  if [ "$pin" != "$latest" ]; then
    echo "::error file=$mod::toolchain is ${pin:-unset}; set it to $latest, the newest Go release, so the catalog validator scans with a patched Go"
    status=1
  fi

  if [ -f "$dir/Dockerfile" ] && grep -qE '^FROM golang:' "$dir/Dockerfile" &&
    ! grep -qE "^FROM golang:${latest#go}(-|$| )" "$dir/Dockerfile"; then
    echo "::error file=$dir/Dockerfile::build image is not golang:${latest#go}; keep it on the same Go as the toolchain line"
    status=1
  fi

  # GOTOOLCHAIN makes go (and govulncheck's standard library report) use the
  # pinned version exactly, downloading it if needed.
  if ! (cd "$dir" && GOTOOLCHAIN="${pin:-local}" go run "golang.org/x/vuln/cmd/govulncheck@$GOVULNCHECK_VERSION" ./...); then
    echo "::error file=$mod::govulncheck found vulnerabilities (see above)"
    status=1
  fi
done

exit $status
