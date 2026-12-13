#!/usr/bin/env bash
# Copies the build assets of a web image to the bucket CloudFront serves them
# from (decision 038), before the Lambda starts using that image.
#
#   bash scripts/publish-assets.sh <image-ref> <bucket>
set -euo pipefail

image="${1:?image ref}"
bucket="${2:?assets bucket}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# MSYS_NO_PATHCONV: keep the container path as is on Git Bash.
MSYS_NO_PATHCONV=1 docker run --rm --platform linux/amd64 --entrypoint tar "$image" \
  -c -C /app/.next/static . | tar -x -C "$work"
src=$(cygpath -w "$work" 2>/dev/null || echo "$work")

# Every file is uploaded each time, which also restarts its expiry in the bucket.
# Content types are explicit: with `nosniff` a script guessed as text does not run.
for extension in $(find "$work" -type f | sed 's/.*\.//' | sort -u); do
  case "$extension" in
    js | mjs) type="application/javascript; charset=utf-8" ;;
    css) type="text/css; charset=utf-8" ;;
    json) type="application/json" ;;
    woff2) type="font/woff2" ;;
    ico) type="image/x-icon" ;;
    svg) type="image/svg+xml" ;;
    png) type="image/png" ;;
    *) type="application/octet-stream" ;;
  esac
  # _ssgManifest.js lists the dynamic routes and must stay a 404 (decision 028).
  aws s3 cp "$src" "s3://$bucket/_next/static/" --recursive --only-show-errors \
    --exclude "*" --include "*.$extension" --exclude "*_ssgManifest.js" \
    --content-type "$type" --cache-control "public, max-age=31536000, immutable"
done
echo "    published $(find "$work" -type f ! -name _ssgManifest.js | wc -l) static assets"
