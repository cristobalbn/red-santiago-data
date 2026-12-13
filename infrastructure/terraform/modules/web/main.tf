# Web application: Next.js container on Lambda behind CloudFront.
#
# Persistent (cheap, always present): ECR repository, IAM role, security group,
# build assets bucket and its CloudFront origin access control.
# Session-scoped (var.enabled): NAT instance, Lambda + Function URL, CloudFront.
# `make dev-up` / `make dev-down` toggle var.enabled, so nothing billed per
# hour exists outside work sessions.

terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.73"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }
}

variable "operator_function_arn" {
  description = "Pipeline operator Lambda (null until the pipeline exists)"
  type        = string
  default     = null
}

variable "operator_function_name" {
  type    = string
  default = null
}

variable "name_prefix" {
  type = string
}

variable "enabled" {
  description = "Create the session-scoped resources (NAT, Lambda, CloudFront)"
  type        = bool
  default     = false
}

variable "image_tag" {
  description = "Tag of the web image in ECR to deploy"
  type        = string
  default     = ""
}

variable "vpc_id" {
  type = string
}

variable "vpc_cidr" {
  type = string
}

variable "public_subnet_id" {
  type = string
}

variable "private_subnet_ids" {
  type = list(string)
}

variable "private_route_table_id" {
  type = string
}

variable "db_security_group_id" {
  type = string
}

variable "ssm_prefix" {
  type = string
}

variable "data_lake_bucket" {
  type = string
}

variable "data_lake_bucket_arn" {
  type = string
}

variable "user_pool_arn" {
  type = string
}

variable "athena_workgroup" {
  type = string
}

variable "glue_job_name" {
  type = string
}

variable "silver_database" {
  type = string
}

variable "gold_database" {
  type = string
}

variable "monitored_queue_arns" {
  description = "Queues whose depth the monitoring page reads"
  type        = list(string)
}

variable "log_retention_days" {
  type    = number
  default = 14
}

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  region     = data.aws_region.current.region
  account_id = data.aws_caller_identity.current.account_id
  enabled    = var.enabled && var.image_tag != ""
  count      = local.enabled ? 1 : 0
  glue_arn   = "arn:aws:glue:${local.region}:${local.account_id}"
  databases  = [var.silver_database, var.gold_database]

  function_name = "${var.name_prefix}-web"
  # Built from the name, so a session plan does not have to refresh the bucket.
  assets_bucket = "${var.name_prefix}-web-assets-${local.account_id}"
}

# ================================================================ persistent

resource "aws_ecr_repository" "web" {
  name                 = "${var.name_prefix}-web"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true
  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "web" {
  repository = aws_ecr_repository.web.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 3 images (ECR storage is billed per GB)"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 3 }
      action       = { type = "expire" }
    }]
  })
}

# --- Build assets ------------------------------------------------------------
# CloudFront reads /_next/static/* from here instead of asking the web Lambda:
# a cold page asks for more files at once than the account runs Lambdas
# (decision 038). Each session start uploads the files of the deployed image.

resource "aws_s3_bucket" "assets" {
  bucket        = local.assets_bucket
  force_destroy = true # only copies of what is in the web image
}

resource "aws_s3_bucket_public_access_block" "assets" {
  bucket                  = aws_s3_bucket.assets.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "assets" {
  bucket = aws_s3_bucket.assets.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "assets" {
  bucket = aws_s3_bucket.assets.id
  rule {
    id     = "expire-old-builds"
    status = "Enabled"
    filter {}
    expiration {
      days = 30
    }
  }
}

resource "aws_s3_bucket_policy" "assets" {
  bucket = aws_s3_bucket.assets.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # ListBucket makes a missing file a 404 instead of a 403.
        Sid       = "ReadFromCloudFront"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = ["s3:GetObject", "s3:ListBucket"]
        Resource  = [aws_s3_bucket.assets.arn, "${aws_s3_bucket.assets.arn}/_next/static/*"]
        # Distributions are recreated on every session, so their id is unknown here.
        Condition = { ArnLike = { "AWS:SourceArn" = "arn:aws:cloudfront::${local.account_id}:distribution/*" } }
      },
      {
        Sid       = "DenyInsecureTransport"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [aws_s3_bucket.assets.arn, "${aws_s3_bucket.assets.arn}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      },
    ]
  })
  depends_on = [aws_s3_bucket_public_access_block.assets]
}

resource "aws_cloudfront_origin_access_control" "assets" {
  name                              = "${var.name_prefix}-web-assets"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_security_group" "lambda" {
  name        = "${var.name_prefix}-web-lambda"
  description = "Web Lambda: outbound only"
  vpc_id      = var.vpc_id
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_vpc_security_group_ingress_rule" "db_from_lambda" {
  security_group_id            = var.db_security_group_id
  referenced_security_group_id = aws_security_group.lambda.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  description                  = "PostgreSQL from the web Lambda"
}

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "web" {
  statement {
    sid       = "Config"
    actions   = ["ssm:GetParametersByPath"]
    resources = ["arn:aws:ssm:${local.region}:${local.account_id}:parameter${var.ssm_prefix}"]
  }
  dynamic "statement" {
    for_each = var.operator_function_arn == null ? [] : [var.operator_function_arn]
    content {
      sid       = "PipelineOperator" # loads and quarantine decisions (decision 032)
      actions   = ["lambda:InvokeFunction"]
      resources = [statement.value]
    }
  }
  # The assistant: one in-region model, no inference profiles (decision 037).
  statement {
    sid       = "AssistantModel"
    actions   = ["bedrock:InvokeModel"]
    resources = ["arn:aws:bedrock:${local.region}::foundation-model/amazon.nova-lite-v1:0"]
  }
  statement {
    sid     = "ReadLake"
    actions = ["s3:GetObject"]
    resources = [
      "${var.data_lake_bucket_arn}/ops/*",
      "${var.data_lake_bucket_arn}/serving/*",
      "${var.data_lake_bucket_arn}/silver/*",
      "${var.data_lake_bucket_arn}/gold/*",
      "${var.data_lake_bucket_arn}/athena-results/*",
    ]
  }
  statement {
    sid       = "WriteQueryResults"
    actions   = ["s3:PutObject", "s3:AbortMultipartUpload"]
    resources = ["${var.data_lake_bucket_arn}/athena-results/web/*"]
  }
  statement {
    sid       = "ListLake"
    actions   = ["s3:ListBucket", "s3:GetBucketLocation"]
    resources = [var.data_lake_bucket_arn]
  }
  statement {
    sid = "Athena"
    actions = [
      "athena:StartQueryExecution", "athena:GetQueryExecution", "athena:GetQueryResults",
      "athena:StopQueryExecution", "athena:GetWorkGroup",
    ]
    resources = ["arn:aws:athena:${local.region}:${local.account_id}:workgroup/${var.athena_workgroup}"]
  }
  statement {
    sid = "CatalogRead"
    actions = [
      "glue:GetDatabase", "glue:GetDatabases", "glue:GetTable", "glue:GetTables",
      "glue:GetPartition", "glue:GetPartitions", "glue:BatchGetPartition",
    ]
    resources = concat(
      ["${local.glue_arn}:catalog"],
      [for db in local.databases : "${local.glue_arn}:database/${db}"],
      [for db in local.databases : "${local.glue_arn}:table/${db}/*"],
    )
  }
  # Athena needs to resolve the default database even when queries never use it.
  statement {
    sid       = "CatalogDefaultDatabase"
    actions   = ["glue:GetDatabase"]
    resources = ["${local.glue_arn}:catalog", "${local.glue_arn}:database/default"]
  }
  statement {
    sid       = "GlueJobRuns"
    actions   = ["glue:GetJobRuns"]
    resources = ["arn:aws:glue:${local.region}:${local.account_id}:job/${var.glue_job_name}"]
  }
  statement {
    sid       = "QueueDepth"
    actions   = ["sqs:GetQueueUrl", "sqs:GetQueueAttributes"]
    resources = var.monitored_queue_arns
  }
  statement {
    sid     = "DescribeAlarms"
    actions = ["cloudwatch:DescribeAlarms"]
    # DescribeAlarms requires a wildcard resource to include composite alarms.
    resources = ["*"]
  }
  statement {
    sid = "ManageUsers"
    actions = [
      "cognito-idp:AdminCreateUser", "cognito-idp:AdminDisableUser",
      "cognito-idp:AdminEnableUser", "cognito-idp:AdminUserGlobalSignOut",
    ]
    resources = [var.user_pool_arn]
  }
}

resource "aws_iam_role" "web" {
  name               = "${var.name_prefix}-web"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "web" {
  role   = aws_iam_role.web.id
  policy = data.aws_iam_policy_document.web.json
}

resource "aws_iam_role_policy_attachment" "vpc_access" {
  role       = aws_iam_role.web.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}

resource "aws_cloudwatch_log_group" "web" {
  name              = "/aws/lambda/${var.name_prefix}-web"
  retention_in_days = var.log_retention_days
}

resource "random_password" "origin_verify" {
  length  = 40
  special = false
}

resource "aws_ssm_parameter" "origin_verify" {
  name  = "${var.ssm_prefix}/ORIGIN_VERIFY_SECRET"
  type  = "SecureString"
  value = random_password.origin_verify.result
}

# ================================================================ session-scoped

# --- NAT instance (instead of a NAT Gateway) ---------------------------------

data "aws_ssm_parameter" "al2023_arm64" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64"
}

resource "aws_security_group" "nat" {
  count       = local.count
  name        = "${var.name_prefix}-nat"
  description = "NAT instance: forwards traffic from the VPC"
  vpc_id      = var.vpc_id
  tags        = { Name = "${var.name_prefix}-nat" }
  ingress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = [var.vpc_cidr]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "nat" {
  count                       = local.count
  ami                         = data.aws_ssm_parameter.al2023_arm64.value
  instance_type               = "t4g.micro" # smallest type allowed by the AWS Free plan
  subnet_id                   = var.public_subnet_id
  vpc_security_group_ids      = [aws_security_group.nat[0].id]
  associate_public_ip_address = true
  source_dest_check           = false
  metadata_options {
    http_tokens = "required"
  }
  user_data = <<-EOT
    #!/bin/bash
    set -euo pipefail
    dnf install -y iptables-nft
    echo 'net.ipv4.ip_forward = 1' > /etc/sysctl.d/90-nat.conf
    sysctl --system
    IFACE=$(ip route show default | awk '{print $5}')
    iptables -t nat -A POSTROUTING -o "$IFACE" -s ${var.vpc_cidr} -j MASQUERADE
  EOT
  tags      = { Name = "${var.name_prefix}-nat" }
}

resource "aws_route" "private_default" {
  count                  = local.count
  route_table_id         = var.private_route_table_id
  destination_cidr_block = "0.0.0.0/0"
  network_interface_id   = aws_instance.nat[0].primary_network_interface_id
}

# --- Lambda --------------------------------------------------------------------

resource "aws_lambda_function" "web" {
  count         = local.count
  function_name = local.function_name
  role          = aws_iam_role.web.arn
  package_type  = "Image"
  image_uri     = "${aws_ecr_repository.web.repository_url}:${var.image_tag}"
  architectures = ["x86_64"]
  memory_size   = 1024
  timeout       = 30
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.web.name
  }
  vpc_config {
    subnet_ids         = var.private_subnet_ids
    security_group_ids = [aws_security_group.lambda.id]
  }
  environment {
    variables = merge({
      SSM_PREFIX       = var.ssm_prefix
      RUN_MIGRATIONS   = "true"
      DATA_LAKE_BUCKET = var.data_lake_bucket
      DB_POOL_MAX      = "2"
      CHAT_ENABLED     = tostring(var.chat_enabled)
    }, var.operator_function_name == null ? {} : { OPERATOR_FUNCTION_NAME = var.operator_function_name })
  }
  depends_on = [aws_route.private_default, aws_iam_role_policy_attachment.vpc_access]
}

resource "aws_lambda_function_url" "web" {
  count              = local.count
  function_name      = aws_lambda_function.web[0].function_name
  authorization_type = "NONE" # access restricted by the CloudFront secret header (checked in proxy.ts)
}

# --- CloudFront ----------------------------------------------------------------

# Passes the viewer host so Next.js validates Server Action origins correctly
# (the origin request carries the Function URL host instead).
resource "aws_cloudfront_function" "forwarded_host" {
  count   = local.count
  name    = "${var.name_prefix}-forwarded-host"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = <<-EOT
    function handler(event) {
      var request = event.request;
      request.headers["x-forwarded-host"] = { value: request.headers.host.value };
      return request;
    }
  EOT
}

locals {
  caching_disabled              = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
  caching_optimized             = "658327ea-f89d-4fab-a63d-7e88639e58f6"
  all_viewer_except_host_header = "b689b0a8-53d0-40ab-baf2-68738e2966ac"
  security_headers              = "67f7725c-6f97-4210-82d7-5512b31e9d03" # managed SecurityHeadersPolicy
  function_url_domain           = local.enabled ? trimsuffix(trimprefix(aws_lambda_function_url.web[0].function_url, "https://"), "/") : ""
}

resource "aws_cloudfront_distribution" "web" {
  count           = local.count
  enabled         = true
  comment         = "${var.name_prefix} web"
  price_class     = "PriceClass_100"
  is_ipv6_enabled = true

  origin {
    origin_id   = "lambda"
    domain_name = local.function_url_domain
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
    custom_header {
      name  = "x-origin-verify"
      value = random_password.origin_verify.result
    }
  }

  origin {
    origin_id                = "assets"
    domain_name              = "${local.assets_bucket}.s3.${local.region}.amazonaws.com"
    origin_access_control_id = aws_cloudfront_origin_access_control.assets.id
  }

  default_cache_behavior {
    target_origin_id         = "lambda"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = local.caching_disabled
    origin_request_policy_id = local.all_viewer_except_host_header
    compress                 = true
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.forwarded_host[0].arn
    }
  }

  ordered_cache_behavior {
    path_pattern               = "/_next/static/*"
    target_origin_id           = "assets"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = local.caching_optimized
    response_headers_policy_id = local.security_headers
    compress                   = true
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

resource "aws_ssm_parameter" "app_url" {
  count = local.count
  name  = "${var.ssm_prefix}/APP_URL"
  type  = "String"
  value = "https://${aws_cloudfront_distribution.web[0].domain_name}"
}

# ================================================================ outputs

output "ecr_repository_url" {
  value = aws_ecr_repository.web.repository_url
}

output "assets_bucket" {
  value = local.assets_bucket
}

output "function_name" {
  description = "Stable Lambda name, available with the web session disabled"
  value       = local.function_name
}

output "app_url" {
  value = local.enabled ? "https://${aws_cloudfront_distribution.web[0].domain_name}" : null
}

variable "chat_enabled" {
  description = "Kill switch of the assistant (Amazon Bedrock, decision 037)."
  type        = bool
  default     = false
}
