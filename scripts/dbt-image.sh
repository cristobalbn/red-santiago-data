#!/usr/bin/env bash
# Builds the dbt (Gold) Lambda image, pushes it to ECR, records its tag in SSM
# and applies Terraform so the dbt Lambda and the daily state machine use it.
#   make dbt-image                  (publish and apply)
#   bash scripts/dbt-image.sh --publish-only  (publish from GitHub Actions)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TF_DIR="$ROOT/infrastructure/terraform/environments/dev"
export AWS_REGION=us-east-2 AWS_PAGER=""

publish_only=false
if [ "$#" -eq 1 ] && [ "$1" = "--publish-only" ]; then
  publish_only=true
elif [ "$#" -ne 0 ]; then
  echo "Usage: $0 [--publish-only]" >&2
  exit 2
fi

aws sts get-caller-identity --query Account --output text >/dev/null || { echo "Run 'aws login' first"; exit 1; }

# The repository and the SSM parameter must exist before the first push.
if [ "$publish_only" = false ]; then
  terraform -chdir="$TF_DIR" apply -auto-approve -input=false \
    -target=module.orchestration.aws_ecr_repository.dbt \
    -target=module.orchestration.aws_ecr_lifecycle_policy.dbt \
    -target=module.orchestration.aws_ssm_parameter.dbt_image_tag
fi
# A targeted apply does not refresh root outputs, so read the names from AWS.
repo=$(aws ecr describe-repositories --repository-names rsd-dev-dbt --query 'repositories[0].repositoryUri' --output text)
param=/rsd/dev/dbt/image_tag

# Tag = commit + hash of uncommitted changes in processing/dbt (same content -> same tag).
tag=$(git -C "$ROOT" rev-parse --short HEAD)
if [ -n "$(git -C "$ROOT" status --porcelain -- processing/dbt)" ]; then
  dirty=$( (git -C "$ROOT" diff HEAD -- processing/dbt; git -C "$ROOT" ls-files --others --exclude-standard -- processing/dbt | xargs -r -I{} cat "$ROOT/{}") | sha1sum | cut -c1-8)
  tag="$tag-dirty-$dirty"
fi

if aws ecr describe-images --repository-name "${repo##*/}" --image-ids imageTag="$tag" >/dev/null 2>&1; then
  echo "==> $tag already in ECR"
else
  if [ "$publish_only" = true ]; then
    # ECR keeps the last three images. Leave room for the deployed image
    # when publishing a candidate that Terraform has not activated yet.
    active_tag=$(MSYS_NO_PATHCONV=1 aws ssm get-parameter --name "$param" --query Parameter.Value --output text)
    if [ "$active_tag" != "none" ]; then
      recent_tags=$(aws ecr describe-images --repository-name "${repo##*/}" \
        --query 'sort_by(imageDetails, &imagePushedAt)[-2:].imageTags' --output json)
      if ! jq -e --arg active "$active_tag" 'flatten | index($active) != null' <<< "$recent_tags" >/dev/null; then
        echo "Publishing another image could expire the deployed tag $active_tag. Activate a newer image first." >&2
        exit 1
      fi
    fi
  fi
  echo "==> Building $repo:$tag"
  tmp_config="$(mktemp -d)"; trap 'rm -rf "$tmp_config"' EXIT
  DOCKER_CONFIG="$(cygpath -w "$tmp_config" 2>/dev/null || echo "$tmp_config")"; export DOCKER_CONFIG
  if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
    aws ecr get-login-password | docker login --username AWS --password-stdin "${repo%%/*}"
  else
    # Same ECR credential helper as the web image (see dev-up.sh).
    PATH="$HOME/.local/bin:$PATH"
    printf '{"credHelpers":{"%s":"ecr-login"}}' "${repo%%/*}" > "$tmp_config/config.json"
  fi
  docker build --platform linux/amd64 --provenance=false --sbom=false -t "$repo:$tag" "$ROOT/processing/dbt"
  docker push "$repo:$tag" >/dev/null
  echo "    pushed $tag"
fi

if [ "$publish_only" = true ]; then
  printf 'Published dbt image: %s:%s\n' "$repo" "$tag"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf 'Imagen dbt publicada en ECR: `%s:%s`\n' "$repo" "$tag" >> "$GITHUB_STEP_SUMMARY"
  fi
  exit 0
fi

# MSYS_NO_PATHCONV: Git Bash would turn "/rsd/..." into a Windows path.
MSYS_NO_PATHCONV=1 aws ssm put-parameter --name "$param" --type String --value "$tag" --overwrite >/dev/null
echo "==> Applying the orchestration"
terraform -chdir="$TF_DIR" apply -auto-approve -input=false
