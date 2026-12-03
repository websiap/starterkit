#!/bin/sh
# Builds the agent for linux/amd64 and linux/arm64 into public/agent/, served by the app as static files
# (install.sh downloads them). The binaries are committed: run this after changing the agent, and bump agent/VERSION.
set -eu
cd "$(dirname "$0")"
version=$(cat VERSION)
out=../public/agent
mkdir -p "$out"
for arch in amd64 arm64; do
  CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -trimpath -ldflags "-s -w -X main.version=$version" -o "$out/websiap-agent-linux-$arch" .
done
cd "$out"
sha256sum websiap-agent-linux-amd64 websiap-agent-linux-arm64 > SHA256SUMS
echo "$version" > VERSION
echo "Built websiap-agent $version:"
ls -l websiap-agent-linux-*
