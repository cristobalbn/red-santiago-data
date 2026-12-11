# Daily orchestration (decisions 017 and 018):
#
#   04:30 America/Santiago  ->  Step Functions
#     CloseRun (finalizer Lambda) until the sweep is done
#     -> if routes changed: Glue bronze->silver (.sync) -> dbt Gold (container Lambda)
#     -> Publish serving layer (serving/network/*) for the web
#
# Costs: Step Functions standard ~20 transitions/day, Lambda within the free
# tier, Glue only when something changed (~USD 0.02), Athena < 10 MB/day.
# No resource is billed by the hour.

terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.73"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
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

variable "processing_src_dir" {
  description = "Path to processing/src"
  type        = string
}

variable "athena_workgroup" {
  type = string
}

variable "silver_database" {
  type = string
}

variable "gold_database" {
  type = string
}

variable "glue_job_name" {
  type = string
}

variable "finalizer_function_arn" {
  type = string
}

variable "schedule_expression" {
  description = "Evaluated in America/Santiago; the sweep starts at 04:00 and takes ~25 min"
  type        = string
  default     = "cron(30 4 * * ? *)"
}

variable "schedule_enabled" {
  type    = bool
  default = true
}

variable "log_retention_days" {
  type    = number
  default = 14
}

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  region      = data.aws_region.current.region
  account_id  = data.aws_caller_identity.current.account_id
  catalog_arn = "arn:aws:glue:${local.region}:${local.account_id}"
  db_silver   = var.silver_database
  db_gold     = var.gold_database
  db_staging  = "${var.silver_database}_stg"
  workgroup   = "arn:aws:athena:${local.region}:${local.account_id}:workgroup/${var.athena_workgroup}"
  # The dbt image tag lives in SSM: `make dbt-image` writes it after pushing, and the
  # dbt Lambda (and the state machine) only exist once an image was published.
  dbt_image_tag = aws_ssm_parameter.dbt_image_tag.insecure_value
  dbt_enabled   = local.dbt_image_tag != "none"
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

# ---------------------------------------------------------------- publisher (serving layer)

data "archive_file" "publisher" {
  type        = "zip"
  output_path = "${path.root}/.build/rsd_publisher.zip"
  source {
    content  = file("${var.processing_src_dir}/rsd_processing/__init__.py")
    filename = "rsd_processing/__init__.py"
  }
  source {
    content  = file("${var.processing_src_dir}/rsd_processing/serving.py")
    filename = "rsd_processing/serving.py"
  }
  source {
    content  = file("${var.processing_src_dir}/rsd_processing/jobs/__init__.py")
    filename = "rsd_processing/jobs/__init__.py"
  }
  source {
    content  = file("${var.processing_src_dir}/rsd_processing/jobs/publish_serving.py")
    filename = "rsd_processing/jobs/publish_serving.py"
  }
}

resource "aws_cloudwatch_log_group" "publisher" {
  name              = "/aws/lambda/${var.name_prefix}-serving-publisher"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "publisher" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.publisher.arn}:*"]
  }
  statement {
    sid       = "Athena"
    actions   = ["athena:StartQueryExecution", "athena:GetQueryExecution", "athena:StopQueryExecution", "athena:GetWorkGroup"]
    resources = [local.workgroup]
  }
  statement {
    sid     = "CatalogRead"
    actions = ["glue:GetDatabase", "glue:GetDatabases", "glue:GetTable", "glue:GetTables", "glue:GetPartition", "glue:GetPartitions"]
    resources = [
      "${local.catalog_arn}:catalog",
      "${local.catalog_arn}:database/${local.db_silver}",
      "${local.catalog_arn}:database/${local.db_gold}",
      "${local.catalog_arn}:table/${local.db_silver}/*",
      "${local.catalog_arn}:table/${local.db_gold}/*",
    ]
  }
  statement {
    sid     = "ReadLake"
    actions = ["s3:GetObject"]
    resources = [
      "${var.data_lake_bucket_arn}/silver/*",
      "${var.data_lake_bucket_arn}/gold/*",
      "${var.data_lake_bucket_arn}/bronze/redcl/servicios/latest.json.gz",
      "${var.data_lake_bucket_arn}/serving/network/meta.json", # keeps builtFromRun when nothing was rebuilt
    ]
  }
  statement {
    sid       = "QueryResults"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:AbortMultipartUpload"]
    resources = ["${var.data_lake_bucket_arn}/athena-results/serving/*"]
  }
  statement {
    sid       = "PublishServing"
    actions   = ["s3:PutObject"]
    resources = ["${var.data_lake_bucket_arn}/serving/network/*"]
  }
  statement {
    sid       = "ListLake"
    actions   = ["s3:ListBucket", "s3:GetBucketLocation"]
    resources = [var.data_lake_bucket_arn]
  }
}

resource "aws_iam_role" "publisher" {
  name               = "${var.name_prefix}-serving-publisher"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "publisher" {
  role   = aws_iam_role.publisher.id
  policy = data.aws_iam_policy_document.publisher.json
}

resource "aws_lambda_function" "publisher" {
  function_name    = "${var.name_prefix}-serving-publisher"
  role             = aws_iam_role.publisher.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "rsd_processing.jobs.publish_serving.handler"
  filename         = data.archive_file.publisher.output_path
  source_code_hash = data.archive_file.publisher.output_base64sha256
  memory_size      = 1024
  timeout          = 300
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.publisher.name
  }
  environment {
    variables = {
      DATA_LAKE_BUCKET = var.data_lake_bucket
      ATHENA_WORKGROUP = var.athena_workgroup
      SILVER_DATABASE  = local.db_silver
      GOLD_DATABASE    = local.db_gold
    }
  }
}

# ---------------------------------------------------------------- dbt (Gold) in a container Lambda

resource "aws_ecr_repository" "dbt" {
  name                 = "${var.name_prefix}-dbt"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true
  image_scanning_configuration {
    scan_on_push = false
  }
}

resource "aws_ecr_lifecycle_policy" "dbt" {
  repository = aws_ecr_repository.dbt.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 3 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 3 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_ssm_parameter" "dbt_image_tag" {
  name           = "/${replace(var.name_prefix, "-", "/")}/dbt/image_tag"
  type           = "String"
  insecure_value = "none"
  description    = "Tag of the dbt image in ECR; written by `make dbt-image`"
  lifecycle {
    ignore_changes = [insecure_value]
  }
}

resource "aws_cloudwatch_log_group" "dbt" {
  name              = "/aws/lambda/${var.name_prefix}-dbt-gold"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "dbt" {
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.dbt.arn}:*"]
  }
  statement {
    sid       = "Athena"
    actions   = ["athena:StartQueryExecution", "athena:GetQueryExecution", "athena:GetQueryResults", "athena:StopQueryExecution", "athena:GetWorkGroup"]
    resources = [local.workgroup]
  }
  statement {
    sid = "SilverCatalogRead"
    actions = [
      "glue:GetDatabase", "glue:GetDatabases", "glue:GetTable", "glue:GetTables",
      "glue:GetPartition", "glue:GetPartitions", "glue:BatchGetPartition",
    ]
    resources = [
      "${local.catalog_arn}:catalog",
      "${local.catalog_arn}:database/${local.db_silver}",
      "${local.catalog_arn}:table/${local.db_silver}/*",
    ]
  }
  # The catalog ARN is required as an ancestor. It does not open writes on Silver:
  # Glue also checks the database and table ARNs, which are not listed here.
  statement {
    sid = "ModelCatalogWrite"
    actions = [
      "glue:GetDatabase", "glue:GetDatabases", "glue:CreateDatabase",
      "glue:GetTable", "glue:GetTables", "glue:CreateTable", "glue:UpdateTable", "glue:DeleteTable", "glue:BatchDeleteTable",
      "glue:GetPartition", "glue:GetPartitions", "glue:BatchGetPartition", "glue:BatchCreatePartition", "glue:BatchDeletePartition",
      "glue:GetTableVersions", "glue:DeleteTableVersion", "glue:BatchDeleteTableVersion",
    ]
    resources = [
      "${local.catalog_arn}:catalog",
      "${local.catalog_arn}:database/${local.db_staging}",
      "${local.catalog_arn}:database/${local.db_gold}",
      "${local.catalog_arn}:table/${local.db_staging}/*",
      "${local.catalog_arn}:table/${local.db_gold}/*",
    ]
  }
  statement {
    sid       = "ReadSilver"
    actions   = ["s3:GetObject"]
    resources = ["${var.data_lake_bucket_arn}/silver/*"]
  }
  statement {
    sid       = "WriteGold"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload"]
    resources = ["${var.data_lake_bucket_arn}/gold/*", "${var.data_lake_bucket_arn}/athena-results/dbt/*"]
  }
  statement {
    sid       = "PublishQuality"
    actions   = ["s3:PutObject"]
    resources = ["${var.data_lake_bucket_arn}/ops/data_quality/*"]
  }
  statement {
    sid       = "ListLake"
    actions   = ["s3:ListBucket", "s3:GetBucketLocation", "s3:ListBucketMultipartUploads"]
    resources = [var.data_lake_bucket_arn]
  }
}

resource "aws_iam_role" "dbt" {
  name               = "${var.name_prefix}-dbt-gold"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "dbt" {
  role   = aws_iam_role.dbt.id
  policy = data.aws_iam_policy_document.dbt.json
}

resource "aws_lambda_function" "dbt" {
  count         = local.dbt_enabled ? 1 : 0
  function_name = "${var.name_prefix}-dbt-gold"
  role          = aws_iam_role.dbt.arn
  package_type  = "Image"
  image_uri     = "${aws_ecr_repository.dbt.repository_url}:${local.dbt_image_tag}"
  architectures = ["x86_64"]
  memory_size   = 1024
  timeout       = 900
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.dbt.name
  }
  environment {
    variables = {
      DATA_LAKE_BUCKET = var.data_lake_bucket
      AWS_ACCOUNT_ID   = local.account_id
    }
  }
}

# ---------------------------------------------------------------- state machine

data "aws_iam_policy_document" "states_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["states.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "states" {
  name               = "${var.name_prefix}-daily-pipeline"
  assume_role_policy = data.aws_iam_policy_document.states_assume.json
}

resource "aws_iam_role_policy" "states" {
  count = local.dbt_enabled ? 1 : 0
  role  = aws_iam_role.states.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "InvokeSteps"
        Effect   = "Allow"
        Action   = "lambda:InvokeFunction"
        Resource = [var.finalizer_function_arn, aws_lambda_function.publisher.arn, aws_lambda_function.dbt[0].arn]
      },
      {
        Sid      = "RunGlueJob"
        Effect   = "Allow"
        Action   = ["glue:StartJobRun", "glue:GetJobRun", "glue:GetJobRuns", "glue:BatchStopJobRun"]
        Resource = "arn:aws:glue:${local.region}:${local.account_id}:job/${var.glue_job_name}"
      },
    ]
  })
}

locals {
  lambda_retry = [{
    ErrorEquals     = ["Lambda.ServiceException", "Lambda.AWSLambdaException", "Lambda.SdkClientException", "Lambda.TooManyRequestsException"]
    IntervalSeconds = 5
    MaxAttempts     = 3
    BackoffRate     = 2
  }]
  definition = local.dbt_enabled ? jsonencode({
    Comment        = "Daily pipeline: close the sweep, rebuild Silver/Gold if routes changed, publish the serving layer."
    StartAt        = "CloseRun"
    TimeoutSeconds = 4 * 3600
    States = {
      CloseRun = {
        Type           = "Task"
        Resource       = "arn:aws:states:::lambda:invoke"
        Parameters     = { FunctionName = var.finalizer_function_arn }
        ResultSelector = { "done.$" = "$.Payload.done", "changed.$" = "$.Payload.changed", "status.$" = "$.Payload.status", "marker.$" = "$.Payload.marker", "runId.$" = "$.Payload.runId" }
        ResultPath     = "$.run"
        Retry          = local.lambda_retry
        Next           = "IsSweepDone"
      }
      IsSweepDone = {
        Type    = "Choice"
        Choices = [{ Variable = "$.run.done", BooleanEquals = true, Next = "DidRoutesChange" }]
        Default = "WaitForSweep"
      }
      WaitForSweep = { Type = "Wait", Seconds = 300, Next = "CloseRun" }
      DidRoutesChange = {
        Type = "Choice"
        Choices = [
          { Variable = "$.run.changed", NumericGreaterThan = 0, Next = "TraceSweepBuild" },
          { And = [{ Variable = "$.force", IsPresent = true }, { Variable = "$.force", BooleanEquals = true }], Next = "TraceExecutionBuild" },
        ]
        Default = "TraceNoBuild"
      }
      # $.build.id follows the rebuild through Glue, dbt, the build mark and the publication
      # (decision 035): the sweep's run_id, or the execution name for a forced rebuild.
      TraceSweepBuild = {
        Type       = "Pass"
        Parameters = { "id.$" = "$.run.runId", source = "sweep" }
        ResultPath = "$.build"
        Next       = "BuildSilver"
      }
      TraceExecutionBuild = {
        Type       = "Pass"
        Parameters = { "id.$" = "$$.Execution.Name", source = "execution" }
        ResultPath = "$.build"
        Next       = "BuildSilver"
      }
      # Nothing rebuilt: the publisher keeps the id of the previous build.
      TraceNoBuild = {
        Type       = "Pass"
        Result     = { id = "", source = "" }
        ResultPath = "$.build"
        Next       = "Publish"
      }
      BuildSilver = {
        Type       = "Task"
        Resource   = "arn:aws:states:::glue:startJobRun.sync"
        Parameters = { JobName = var.glue_job_name, Arguments = { "--built_from_run.$" = "$.build.id" } }
        ResultPath = null
        Catch      = [{ ErrorEquals = ["States.ALL"], ResultPath = "$.error", Next = "PublishAfterFailure" }]
        Next       = "BuildGold"
      }
      BuildGold = {
        Type       = "Task"
        Resource   = "arn:aws:states:::lambda:invoke"
        Parameters = { FunctionName = aws_lambda_function.dbt[0].arn, Payload = { "builtFromRun.$" = "$.build.id" } }
        ResultPath = null
        Retry      = local.lambda_retry
        Catch      = [{ ErrorEquals = ["States.ALL"], ResultPath = "$.error", Next = "PublishAfterFailure" }]
        Next       = "MarkBuilt"
      }
      MarkBuilt = {
        Type       = "Task"
        Resource   = "arn:aws:states:::lambda:invoke"
        Parameters = { FunctionName = var.finalizer_function_arn, Payload = { "built.$" = "$.run.marker", "buildId.$" = "$.build.id", "buildSource.$" = "$.build.source" } }
        ResultPath = null
        Retry      = local.lambda_retry
        Next       = "Publish"
      }
      Publish = {
        Type       = "Task"
        Resource   = "arn:aws:states:::lambda:invoke"
        Parameters = { FunctionName = aws_lambda_function.publisher.arn, Payload = { "builtFromRun.$" = "$.build.id" } }
        ResultPath = null
        Retry      = local.lambda_retry
        Next       = "WasSweepHealthy"
      }
      # A sweep that ended failed or aborted makes the execution fail, so the alarm fires.
      WasSweepHealthy = {
        Type = "Choice"
        Choices = [{
          Or = [
            { Variable = "$.run.status", StringEquals = "failed" },
            { Variable = "$.run.status", StringEquals = "aborted" },
          ]
          Next = "SweepFailed"
        }]
        Default = "Done"
      }
      SweepFailed = { Type = "Fail", Error = "SweepFailed", Cause = "The red.cl sweep ended failed or aborted; see serving/runs.json." }
      Done        = { Type = "Succeed" }
      # Keep the web consistent with whatever was built, then report the failure.
      PublishAfterFailure = {
        Type       = "Task"
        Resource   = "arn:aws:states:::lambda:invoke"
        Parameters = { FunctionName = aws_lambda_function.publisher.arn }
        ResultPath = null
        Retry      = local.lambda_retry
        Next       = "Failed"
      }
      Failed = { Type = "Fail", Error = "PipelineStepFailed", Cause = "Silver or Gold could not be rebuilt; see the execution history." }
    }
  }) : null
}

resource "aws_sfn_state_machine" "daily" {
  count      = local.dbt_enabled ? 1 : 0
  name       = "${var.name_prefix}-daily-pipeline"
  role_arn   = aws_iam_role.states.arn
  type       = "STANDARD"
  definition = local.definition
  depends_on = [aws_iam_role_policy.states]
}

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
  count              = local.dbt_enabled ? 1 : 0
  name               = "${var.name_prefix}-daily-pipeline-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json
}

resource "aws_iam_role_policy" "scheduler" {
  count = local.dbt_enabled ? 1 : 0
  role  = aws_iam_role.scheduler[0].id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "states:StartExecution", Resource = aws_sfn_state_machine.daily[0].arn }]
  })
}

resource "aws_scheduler_schedule" "daily" {
  count                        = local.dbt_enabled ? 1 : 0
  name                         = "${var.name_prefix}-daily-pipeline"
  schedule_expression          = var.schedule_expression
  schedule_expression_timezone = "America/Santiago"
  state                        = var.schedule_enabled ? "ENABLED" : "DISABLED"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_sfn_state_machine.daily[0].arn
    role_arn = aws_iam_role.scheduler[0].arn
    input    = jsonencode({})
    retry_policy {
      maximum_retry_attempts = 1
    }
  }
}

output "dbt_repository_url" {
  value = aws_ecr_repository.dbt.repository_url
}

output "dbt_image_tag_parameter" {
  value = aws_ssm_parameter.dbt_image_tag.name
}

output "pipeline_enabled" {
  value = local.dbt_enabled
}

output "state_machine_arn" {
  value = local.dbt_enabled ? aws_sfn_state_machine.daily[0].arn : null
}

output "publisher_function_name" {
  value = aws_lambda_function.publisher.function_name
}

output "dbt_function_name" {
  value = local.dbt_enabled ? aws_lambda_function.dbt[0].function_name : null
}
