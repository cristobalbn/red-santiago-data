# red.cl ingestion: Scheduler -> planner Lambda -> SQS FIFO -> fetcher Lambda -> S3 bronze.
# Everything here is serverless and costs ~0 at rest.

terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.73"
    }
  }
}

variable "name_prefix" {
  type = string
}

variable "data_lake_bucket" {
  type = string
}

variable "data_lake_bucket_arn" {
  type = string
}

variable "lambda_zip" {
  description = "Path to the ingestion deployment package"
  type        = string
}

variable "schedule_expression" {
  description = "Daily sweep, evaluated in America/Santiago"
  type        = string
  default     = "cron(0 4 * * ? *)"
}

variable "schedule_enabled" {
  type    = bool
  default = true
}

variable "log_retention_days" {
  type    = number
  default = 14
}

locals {
  fetcher_timeout = 300
  runtime         = "python3.13"
}

# ---------------------------------------------------------------- queues

resource "aws_sqs_queue" "dlq" {
  name                      = "${var.name_prefix}-redcl-routes-dlq.fifo"
  fifo_queue                = true
  message_retention_seconds = 1209600 # 14 days, time to inspect failures
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "routes" {
  name                       = "${var.name_prefix}-redcl-routes.fifo"
  fifo_queue                 = true
  visibility_timeout_seconds = local.fetcher_timeout * 6 # AWS recommendation for Lambda sources
  message_retention_seconds  = 86400                     # a sweep is useless after a day
  sqs_managed_sse_enabled    = true

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dlq.arn
    maxReceiveCount     = 3
  })
}

# ---------------------------------------------------------------- IAM

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  # Created by the monitoring module; built by name to avoid a module cycle.
  alerts_topic_arn = "arn:aws:sns:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:${var.name_prefix}-alerts"
}

data "aws_iam_policy_document" "planner" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.planner.arn}:*"]
  }
  statement {
    sid     = "LakeReadWrite"
    actions = ["s3:GetObject", "s3:PutObject"]
    resources = [
      "${var.data_lake_bucket_arn}/ops/pipeline_runs/*",
      "${var.data_lake_bucket_arn}/ops/quarantine/candidates/_servicios/*",
    ]
  }
  statement {
    sid       = "ReadPublishedList"
    actions   = ["s3:GetObject"]
    resources = ["${var.data_lake_bucket_arn}/bronze/redcl/servicios/*"]
  }
  statement {
    sid       = "LakeList" # lets GetObject on a missing key return 404 instead of 403
    actions   = ["s3:ListBucket"]
    resources = [var.data_lake_bucket_arn]
  }
  statement {
    sid       = "Enqueue"
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.routes.arn]
  }
}

data "aws_iam_policy_document" "fetcher" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fetcher.arn}:*"]
  }
  statement {
    sid     = "LakeReadWrite"
    actions = ["s3:GetObject", "s3:PutObject"]
    resources = [
      "${var.data_lake_bucket_arn}/ops/quarantine/candidates/*",
      "${var.data_lake_bucket_arn}/ops/route_results/*",
    ]
  }
  statement {
    sid       = "ComparePublished" # the gate is the only writer of Bronze
    actions   = ["s3:GetObject"]
    resources = ["${var.data_lake_bucket_arn}/bronze/redcl/recorrido/*"]
  }
  statement {
    sid       = "LakeList"
    actions   = ["s3:ListBucket"]
    resources = [var.data_lake_bucket_arn]
  }
  statement {
    sid       = "Consume"
    actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    resources = [aws_sqs_queue.routes.arn]
  }
}

data "aws_iam_policy_document" "finalizer" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.finalizer.arn}:*"]
  }
  statement {
    sid     = "CloseRuns"
    actions = ["s3:GetObject", "s3:PutObject"]
    resources = [
      "${var.data_lake_bucket_arn}/ops/pipeline_runs/*",
      "${var.data_lake_bucket_arn}/serving/runs.json",
    ]
  }
  statement {
    sid     = "QuarantineGate"
    actions = ["s3:GetObject", "s3:PutObject"]
    resources = [
      "${var.data_lake_bucket_arn}/bronze/redcl/recorrido/*",
      "${var.data_lake_bucket_arn}/bronze/redcl/servicios/*",
      "${var.data_lake_bucket_arn}/ops/quarantine/state.json",
      "${var.data_lake_bucket_arn}/ops/quarantine/unbuilt",
      "${var.data_lake_bucket_arn}/serving/quarantine.json",
      "${var.data_lake_bucket_arn}/serving/quarantine/*",
    ]
  }
  statement {
    sid       = "ReadCandidates"
    actions   = ["s3:GetObject"]
    resources = ["${var.data_lake_bucket_arn}/ops/quarantine/candidates/*"]
  }
  statement {
    sid       = "ClearUnbuiltMark"
    actions   = ["s3:DeleteObject"]
    resources = ["${var.data_lake_bucket_arn}/ops/quarantine/unbuilt"]
  }
  statement {
    sid       = "NotifyReview"
    actions   = ["sns:Publish"]
    resources = [local.alerts_topic_arn]
  }
  statement {
    sid       = "ReadResults"
    actions   = ["s3:GetObject"]
    resources = ["${var.data_lake_bucket_arn}/ops/route_results/*"]
  }
  statement {
    sid       = "LakeList"
    actions   = ["s3:ListBucket"]
    resources = [var.data_lake_bucket_arn]
  }
}

resource "aws_iam_role" "finalizer" {
  name               = "${var.name_prefix}-redcl-finalizer"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "finalizer" {
  role   = aws_iam_role.finalizer.id
  policy = data.aws_iam_policy_document.finalizer.json
}

resource "aws_iam_role" "planner" {
  name               = "${var.name_prefix}-redcl-planner"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "planner" {
  role   = aws_iam_role.planner.id
  policy = data.aws_iam_policy_document.planner.json
}

resource "aws_iam_role" "fetcher" {
  name               = "${var.name_prefix}-redcl-fetcher"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "fetcher" {
  role   = aws_iam_role.fetcher.id
  policy = data.aws_iam_policy_document.fetcher.json
}

# ---------------------------------------------------------------- functions

resource "aws_cloudwatch_log_group" "planner" {
  name              = "/aws/lambda/${var.name_prefix}-redcl-planner"
  retention_in_days = var.log_retention_days
}

resource "aws_cloudwatch_log_group" "finalizer" {
  name              = "/aws/lambda/${var.name_prefix}-redcl-finalizer"
  retention_in_days = var.log_retention_days
}

resource "aws_cloudwatch_log_group" "fetcher" {
  name              = "/aws/lambda/${var.name_prefix}-redcl-fetcher"
  retention_in_days = var.log_retention_days
}

resource "aws_lambda_function" "planner" {
  function_name    = "${var.name_prefix}-redcl-planner"
  role             = aws_iam_role.planner.arn
  runtime          = local.runtime
  architectures    = ["arm64"]
  handler          = "rsd_ingestion.handlers.planner_handler"
  filename         = var.lambda_zip
  source_code_hash = filebase64sha256(var.lambda_zip)
  memory_size      = 256
  timeout          = 60
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.planner.name
  }
  environment {
    variables = {
      DATA_LAKE_BUCKET = var.data_lake_bucket
      QUEUE_URL        = aws_sqs_queue.routes.url
    }
  }
}

resource "aws_lambda_function" "fetcher" {
  function_name    = "${var.name_prefix}-redcl-fetcher"
  role             = aws_iam_role.fetcher.arn
  runtime          = local.runtime
  architectures    = ["arm64"]
  handler          = "rsd_ingestion.handlers.fetcher_handler"
  filename         = var.lambda_zip
  source_code_hash = filebase64sha256(var.lambda_zip)
  memory_size      = 256
  timeout          = local.fetcher_timeout
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.fetcher.name
  }
  environment {
    variables = {
      DATA_LAKE_BUCKET = var.data_lake_bucket
    }
  }
}

# Single FIFO message group => batches are processed strictly one at a time,
# so the API never receives parallel requests.
# Closes finished sweep runs and publishes serving/runs.json (called by the orchestration).
resource "aws_lambda_function" "finalizer" {
  function_name    = "${var.name_prefix}-redcl-finalizer"
  role             = aws_iam_role.finalizer.arn
  runtime          = local.runtime
  architectures    = ["arm64"]
  handler          = "rsd_ingestion.handlers.finalizer_handler"
  filename         = var.lambda_zip
  source_code_hash = filebase64sha256(var.lambda_zip)
  memory_size      = 512
  timeout          = 300
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.finalizer.name
  }
  environment {
    variables = {
      DATA_LAKE_BUCKET = var.data_lake_bucket
      ALERTS_TOPIC_ARN = local.alerts_topic_arn
    }
  }
}

resource "aws_lambda_event_source_mapping" "fetcher" {
  event_source_arn        = aws_sqs_queue.routes.arn
  function_name           = aws_lambda_function.fetcher.arn
  batch_size              = 5
  function_response_types = ["ReportBatchItemFailures"]
}

# ---------------------------------------------------------------- schedule

data "aws_iam_policy_document" "scheduler_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "${var.name_prefix}-redcl-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json
}

resource "aws_iam_role_policy" "scheduler" {
  role = aws_iam_role.scheduler.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:InvokeFunction"
      Resource = aws_lambda_function.planner.arn
    }]
  })
}

resource "aws_scheduler_schedule" "daily_sweep" {
  name                         = "${var.name_prefix}-redcl-daily-sweep"
  schedule_expression          = var.schedule_expression
  schedule_expression_timezone = "America/Santiago"
  state                        = var.schedule_enabled ? "ENABLED" : "DISABLED"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.planner.arn
    role_arn = aws_iam_role.scheduler.arn
    input    = jsonencode({})
    retry_policy {
      maximum_retry_attempts = 1
    }
  }
}

# ---------------------------------------------------------------- outputs

output "planner_function_name" {
  value = aws_lambda_function.planner.function_name
}

output "fetcher_function_name" {
  value = aws_lambda_function.fetcher.function_name
}

output "finalizer_function_name" {
  value = aws_lambda_function.finalizer.function_name
}

output "planner_function_arn" {
  value = aws_lambda_function.planner.arn
}

output "finalizer_function_arn" {
  value = aws_lambda_function.finalizer.arn
}

output "routes_queue_url" {
  value = aws_sqs_queue.routes.url
}

output "routes_queue_arn" {
  value = aws_sqs_queue.routes.arn
}

output "dlq_arn" {
  value = aws_sqs_queue.dlq.arn
}

output "dlq_name" {
  value = aws_sqs_queue.dlq.name
}

output "dlq_url" {
  value = aws_sqs_queue.dlq.url
}
