#!/usr/bin/env bash
# Ends a work session: destroys the session-scoped web layer and stops RDS.
# Persistent data (S3, RDS storage, Cognito users, ECR images) is kept.
#   make dev-down
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TF_DIR="$ROOT/infrastructure/terraform/environments/dev"
SESSION_VARS="$TF_DIR/session.auto.tfvars"
DB_ID=rsd-dev-db
export AWS_REGION=us-east-2 AWS_PAGER=""

echo "==> Web layer: removing NAT instance, Lambda and CloudFront"
tag=$(sed -n 's/^web_image_tag *= *"\(.*\)"/\1/p' "$SESSION_VARS" 2>/dev/null || true)
printf 'web_enabled   = false\nweb_image_tag = "%s"\n' "$tag" > "$SESSION_VARS"
terraform_status=0
if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
  bash "$ROOT/scripts/apply-web-session.sh" "$TF_DIR" || terraform_status=$?
else
  terraform -chdir="$TF_DIR" apply -auto-approve -input=false || terraform_status=$?
fi

echo "==> Database"
status=$(aws rds describe-db-instances --db-instance-identifier $DB_ID --query 'DBInstances[0].DBInstanceStatus' --output text)
if [ "$status" = "starting" ]; then
  aws rds wait db-instance-available --db-instance-identifier $DB_ID
  status=available
fi
if [ "$status" = "available" ]; then
  aws rds stop-db-instance --db-instance-identifier $DB_ID >/dev/null
  echo "    stopping"
else
  echo "    status: $status (not stopped by this script)"
fi

echo "==> Check: hourly-billed resources still running"
ec2=$(aws ec2 describe-instances --filters Name=instance-state-name,Values=pending,running Name=tag:Project,Values=red-santiago-data --query 'length(Reservations[].Instances[])' --output text)
cf=$(aws cloudfront list-distributions --query "length(DistributionList.Items[?contains(Comment, 'rsd-')] || \`[]\`)" --output text)
echo "    EC2 instances running: $ec2 | CloudFront distributions: $cf (deletion can take ~15 min)"
if [ "$terraform_status" -ne 0 ]; then
  exit "$terraform_status"
fi
if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
  status=$(aws rds describe-db-instances --db-instance-identifier $DB_ID --query 'DBInstances[0].DBInstanceStatus' --output text)
  [ "$ec2" = "0" ] && [ "$cf" = "0" ] && { [ "$status" = "stopping" ] || [ "$status" = "stopped" ]; }
fi
