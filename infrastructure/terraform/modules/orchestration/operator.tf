# The only door the web has into the pipeline (decision 032): launches loads and
# applies quarantine decisions. Billed per request; nothing runs by the hour.

variable "lambda_zip" {
  description = "Path to the ingestion deployment package"
  type        = string
}

variable "planner_function_arn" {
  type = string
}

variable "routes_queue_url" {
  type = string
}

variable "routes_queue_arn" {
  type = string
}

locals {
  operator_name = "${var.name_prefix}-operator"
}

resource "aws_cloudwatch_log_group" "operator" {
  name              = "/aws/lambda/${local.operator_name}"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "operator" {
  count = local.dbt_enabled ? 1 : 0
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.operator.arn}:*"]
  }
  statement {
    sid     = "PublishApproved"
    actions = ["s3:GetObject", "s3:PutObject"]
    resources = [
      "${var.data_lake_bucket_arn}/bronze/redcl/recorrido/*",
      "${var.data_lake_bucket_arn}/bronze/redcl/servicios/*",
      "${var.data_lake_bucket_arn}/ops/quarantine/state.json",
      "${var.data_lake_bucket_arn}/ops/quarantine/unbuilt",
      "${var.data_lake_bucket_arn}/ops/loads/*",
      "${var.data_lake_bucket_arn}/serving/quarantine.json",
      "${var.data_lake_bucket_arn}/serving/quarantine/*",
      "${var.data_lake_bucket_arn}/serving/loads.json",
    ]
  }
  statement {
    sid     = "ReadOnly"
    actions = ["s3:GetObject"]
    resources = [
      "${var.data_lake_bucket_arn}/serving/runs.json",
      "${var.data_lake_bucket_arn}/ops/quarantine/candidates/*",
    ]
  }
  statement {
    sid       = "ReleaseLock"
    actions   = ["s3:DeleteObject"]
    resources = ["${var.data_lake_bucket_arn}/ops/loads/lock"]
  }
  statement {
    sid       = "LakeList" # lets GetObject on a missing key return 404 instead of 403
    actions   = ["s3:ListBucket"]
    resources = [var.data_lake_bucket_arn]
  }
  statement {
    sid       = "Pipeline"
    actions   = ["states:ListExecutions", "states:StartExecution"]
    resources = [aws_sfn_state_machine.daily[0].arn]
  }
  statement {
    sid       = "Plan"
    actions   = ["lambda:InvokeFunction"]
    resources = [var.planner_function_arn]
  }
  statement {
    sid       = "QueueDepth"
    actions   = ["sqs:GetQueueAttributes"]
    resources = [var.routes_queue_arn]
  }
}

resource "aws_iam_role" "operator" {
  count              = local.dbt_enabled ? 1 : 0
  name               = local.operator_name
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "operator" {
  count  = local.dbt_enabled ? 1 : 0
  role   = aws_iam_role.operator[0].id
  policy = data.aws_iam_policy_document.operator[0].json
}

resource "aws_lambda_function" "operator" {
  count            = local.dbt_enabled ? 1 : 0
  function_name    = local.operator_name
  role             = aws_iam_role.operator[0].arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "rsd_ingestion.operator.handler"
  filename         = var.lambda_zip
  source_code_hash = filebase64sha256(var.lambda_zip)
  memory_size      = 512
  # A large approval publishes hundreds of routes: let it finish even if the web gives up.
  timeout = 120
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.operator.name
  }
  environment {
    variables = {
      DATA_LAKE_BUCKET      = var.data_lake_bucket
      QUEUE_URL             = var.routes_queue_url
      PLANNER_FUNCTION_NAME = var.planner_function_arn
      STATE_MACHINE_ARN     = aws_sfn_state_machine.daily[0].arn
    }
  }
  depends_on = [aws_iam_role_policy.operator]
}

output "operator_function_arn" {
  value = local.dbt_enabled ? aws_lambda_function.operator[0].arn : null
}

output "operator_function_name" {
  value = local.dbt_enabled ? aws_lambda_function.operator[0].function_name : null
}
