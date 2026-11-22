#!/usr/bin/env bash
# Restrict GitHub deployments to the resources that make up a web session.
set -euo pipefail

tf_dir=$1
work_dir=$(mktemp -d)
trap 'rm -f "$work_dir/plan"; rmdir "$work_dir"' EXIT

# Use an absolute native path when Terraform is a Windows executable.
plan=$(cygpath -w "$work_dir/plan" 2>/dev/null || echo "$work_dir/plan")
targets=(
  module.web.aws_cloudfront_distribution.web
  module.web.aws_cloudfront_function.forwarded_host
  module.web.aws_instance.nat
  module.web.aws_lambda_function.web
  module.web.aws_lambda_function_url.web
  module.web.aws_route.private_default
  module.web.aws_security_group.nat
  module.web.aws_ssm_parameter.app_url
  module.auth.aws_cognito_user_pool_client.web
)

flags=()
for target in "${targets[@]}"; do
  flags+=("-target=$target")
done

terraform -chdir="$tf_dir" plan -no-color -input=false -lock-timeout=60s \
  -out="$plan" "${flags[@]}" >/dev/null
terraform -chdir="$tf_dir" show -json "$plan" | python -c '
import json
import sys

allowed = set(sys.argv[1:])
changes = (
    entry for entry in json.load(sys.stdin).get("resource_changes", [])
    if entry["mode"] == "managed" and entry["change"]["actions"] != ["no-op"]
)
for change in changes:
    address = change["address"].split("[", 1)[0]
    if address not in allowed:
        sys.exit(f"Persistent resource {address} needs a local Terraform apply.")
' "${targets[@]}"

terraform -chdir="$tf_dir" apply -no-color -input=false -lock-timeout=60s "$plan"
