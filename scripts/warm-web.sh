#!/usr/bin/env bash
# Warms a freshly deployed web layer before anyone opens it.
#
# Right after `make dev-up` the CloudFront cache is empty (JS chunks get new
# names on every build) and no Lambda instance is running. The first page then
# asks for ~10 chunks at once, each one cold-starts its own instance, and the
# page stays visible but unresponsive until the JavaScript arrives. Requesting
# every static asset once through CloudFront fills the edge cache and leaves a
# few warm instances behind.
#
#   bash scripts/warm-web.sh <app-url> <image-ref>
set -euo pipefail

url="${1:?app url}"
image="${2:-}"

echo "==> Warming $url"
for attempt in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "$url/api/health" || true)
  [ "$code" = "200" ] && break
  sleep 5
done
echo "    health: ${code:-none}"

if [ -z "$image" ] || ! docker image inspect "$image" >/dev/null 2>&1; then
  echo "    image not available locally; skipping static assets"
  exit 0
fi

# Asset paths straight from the deployed image (MSYS_NO_PATHCONV: keep /app as is on Git Bash).
assets=$(MSYS_NO_PATHCONV=1 docker run --rm --entrypoint sh "$image" -c 'cd /app && find .next/static -type f' | sed 's#^\.next#/_next#')
count=$(printf '%s\n' "$assets" | grep -c . || true)
printf '%s\n' "$assets" | xargs -P 8 -I{} curl -s -o /dev/null --compressed "$url{}"
echo "    cached $count static assets"
