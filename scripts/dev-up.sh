#!/usr/bin/env bash
# Starts a work session in AWS: RDS up, web image built and pushed, and the
# session-scoped web layer (NAT instance, Lambda, CloudFront) created.
#   make dev-up
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TF_DIR="$ROOT/infrastructure/terraform/environments/dev"
SESSION_VARS="$TF_DIR/session.auto.tfvars"
REGION=us-east-2
DB_ID=rsd-dev-db
export AWS_REGION=$REGION AWS_PAGER=""

aws sts get-caller-identity --query Account --output text >/dev/null || { echo "Run 'aws login' first"; exit 1; }

echo "==> Database"
status=$(aws rds describe-db-instances --db-instance-identifier $DB_ID --query 'DBInstances[0].DBInstanceStatus' --output text)
for ((attempt=0; attempt<60; attempt++)); do
  [ "$status" = "stopping" ] || break
  sleep 5
  status=$(aws rds describe-db-instances --db-instance-identifier $DB_ID --query 'DBInstances[0].DBInstanceStatus' --output text)
done
if [ "$status" = "stopping" ]; then
  echo "RDS is still stopping. Retry once it is stopped." >&2
  exit 1
fi
if [ "$status" = "stopped" ]; then
  aws rds start-db-instance --db-instance-identifier $DB_ID >/dev/null
  echo "    starting (takes a few minutes)..."
fi
aws rds wait db-instance-available --db-instance-identifier $DB_ID
echo "    available"

echo "==> Web image"
repo=$(terraform -chdir="$TF_DIR" output -json web | python -c "import json,sys;sys.stdout.write(json.load(sys.stdin)['ecr_repository'])")
tag=$(git -C "$ROOT" rev-parse --short HEAD)
if [ -n "$(git -C "$ROOT" status --porcelain -- web)" ]; then
  # Same uncommitted content -> same tag, so the image is not rebuilt needlessly.
  dirty=$( (git -C "$ROOT" diff HEAD -- web; git -C "$ROOT" ls-files --others --exclude-standard -- web | xargs -r -I{} cat "$ROOT/{}") | sha1sum | cut -c1-8)
  tag="$tag-dirty-$dirty"
fi
# Log in even when the image is already pushed: publishing its assets pulls it.
# Amazon ECR credential helper (official AWS tool, in ~/.local/bin): fetches a
# token on demand instead of storing it. The Windows credential store rejects
# ECR tokens ("The stub received bad data"), so `docker login` is not used.
# ~/.local/bin goes first: Docker Desktop bundles an older copy of the helper
# that does not support `aws login` credentials.
tmp_config="$(mktemp -d)"; trap 'rm -rf "$tmp_config"' EXIT
DOCKER_CONFIG="$(cygpath -w "$tmp_config" 2>/dev/null || echo "$tmp_config")"; export DOCKER_CONFIG
if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
  aws ecr get-login-password | docker login --username AWS --password-stdin "${repo%%/*}"
else
  PATH="$HOME/.local/bin:$PATH"
  [ -x "$HOME/.local/bin/docker-credential-ecr-login.exe" ] || [ -x "$HOME/.local/bin/docker-credential-ecr-login" ] \
    || { echo "Install amazon-ecr-credential-helper >= 0.13 in ~/.local/bin"; exit 1; }
  printf '{"credHelpers":{"%s":"ecr-login"}}' "${repo%%/*}" > "$tmp_config/config.json"
fi
if aws ecr describe-images --repository-name "${repo##*/}" --image-ids imageTag="$tag" >/dev/null 2>&1; then
  echo "    $tag already in ECR"
else
  # Lambda needs a single-platform Docker v2 manifest: no provenance/SBOM index.
  docker build --platform linux/amd64 --provenance=false --sbom=false -t "$repo:$tag" "$ROOT/web"
  echo "    pushing $repo:$tag"
  docker push "$repo:$tag" >/dev/null
  echo "    pushed $tag"
fi

echo "==> Build assets"
bucket=$(terraform -chdir="$TF_DIR" output -json web | python -c "import json,sys;sys.stdout.write(json.load(sys.stdin)['assets_bucket'])")
bash "$ROOT/scripts/publish-assets.sh" "$repo:$tag" "$bucket"

echo "==> Web layer (NAT instance, Lambda, CloudFront)"
printf 'web_enabled   = true\nweb_image_tag = "%s"\n' "$tag" > "$SESSION_VARS"
if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
  bash "$ROOT/scripts/apply-web-session.sh" "$TF_DIR"
else
  terraform -chdir="$TF_DIR" apply -auto-approve -input=false
fi

url=$(terraform -chdir="$TF_DIR" output -json web | python -c "import json,sys;sys.stdout.write(json.load(sys.stdin)['app_url'] or '')")
echo
echo "Ready: $url"
echo "When you finish: make dev-down"
