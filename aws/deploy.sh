#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

: "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID (32-char hex)}"
: "${CLOUDFLARE_WORKER_ID:?Set CLOUDFLARE_WORKER_ID (permanent Worker ID)}"

AWS_REGION="${AWS_REGION:-ap-northeast-1}"
STACK_NAME="${STACK_NAME:-cf-oidc-lambda-demo}"
FUNCTION_NAME="${FUNCTION_NAME:-cf-oidc-demo-lambda}"
CREATE_OIDC_PROVIDER="${CREATE_OIDC_PROVIDER:-true}"

echo "Deploying CloudFormation stack '${STACK_NAME}' to region '${AWS_REGION}'..."

aws cloudformation deploy \
  --region "${AWS_REGION}" \
  --stack-name "${STACK_NAME}" \
  --template-file "${SCRIPT_DIR}/template.yaml" \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
    "CloudflareAccountId=${CLOUDFLARE_ACCOUNT_ID}" \
    "CloudflareWorkerId=${CLOUDFLARE_WORKER_ID}" \
    "CreateOidcProvider=${CREATE_OIDC_PROVIDER}" \
    "FunctionName=${FUNCTION_NAME}"

echo ""
echo "Stack outputs:"
aws cloudformation describe-stacks \
  --region "${AWS_REGION}" \
  --stack-name "${STACK_NAME}" \
  --query "Stacks[0].Outputs[*].{Key:OutputKey,Value:OutputValue}" \
  --output table
