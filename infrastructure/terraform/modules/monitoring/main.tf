# Email alerts for the daily pipeline, Lambda functions, and project budget.
# Costs: up to 8 CloudWatch alarms (10 alarm metrics), SNS email (free tier), AWS Budgets
# (2 budgets per account are free).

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

variable "alert_email" {
  description = "Receives alarm and budget emails (confirm the SNS subscription once)"
  type        = string
  sensitive   = true
}

variable "pipeline_enabled" {
  description = "Whether the daily pipeline exists; must be known at plan time (the ARN is not on first apply)"
  type        = bool
}

variable "state_machine_arn" {
  description = "Daily pipeline; null while the orchestration is not deployed"
  type        = string
  default     = null
}

variable "dlq_name" {
  type = string
}

variable "planner_function_name" {
  type = string
}

variable "lambda_error_function_names" {
  description = "Additional Lambda names by alarm suffix"
  type        = map(string)
}

variable "budget_limit_usd" {
  description = "Hard cap for the whole project (AGENTS.md rule 1)"
  type        = number
  default     = 20
}

variable "budget_start" {
  description = "First day counted by the budget (YYYY-MM-DD)"
  type        = string
  default     = "2026-11-01"
}

resource "aws_sns_topic" "alerts" {
  name = "${var.name_prefix}-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

locals {
  alarm_defaults = {
    evaluation_periods  = 1
    comparison_operator = "GreaterThanOrEqualToThreshold"
    threshold           = 1
    treat_missing_data  = "notBreaching"
  }
}

# Failed, timed out or aborted executions of the daily pipeline (including a
# sweep that ended failed/aborted: the state machine fails on purpose).
resource "aws_cloudwatch_metric_alarm" "pipeline" {
  count               = var.pipeline_enabled ? 1 : 0
  alarm_name          = "${var.name_prefix}-daily-pipeline-failed"
  alarm_description   = "The daily pipeline (Step Functions) did not finish. Open its execution history."
  evaluation_periods  = local.alarm_defaults.evaluation_periods
  comparison_operator = local.alarm_defaults.comparison_operator
  threshold           = local.alarm_defaults.threshold
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  alarm_actions       = [aws_sns_topic.alerts.arn]

  metric_query {
    id          = "problems"
    expression  = "failed + timedout + aborted"
    label       = "Executions that did not succeed"
    return_data = true
  }
  dynamic "metric_query" {
    for_each = { failed = "ExecutionsFailed", timedout = "ExecutionsTimedOut", aborted = "ExecutionsAborted" }
    content {
      id = metric_query.key
      metric {
        namespace   = "AWS/States"
        metric_name = metric_query.value
        period      = 3600
        stat        = "Sum"
        dimensions  = { StateMachineArn = var.state_machine_arn }
      }
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "dlq" {
  alarm_name          = "${var.name_prefix}-routes-dlq-not-empty"
  alarm_description   = "Routes failed 3 times and reached the DLQ. Inspect the messages before they expire (14 days)."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = var.dlq_name }
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = local.alarm_defaults.evaluation_periods
  comparison_operator = local.alarm_defaults.comparison_operator
  threshold           = local.alarm_defaults.threshold
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "planner" {
  alarm_name          = "${var.name_prefix}-sweep-planner-errors"
  alarm_description   = "The daily sweep could not start (planner Lambda errors)."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = var.planner_function_name }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = local.alarm_defaults.evaluation_periods
  comparison_operator = local.alarm_defaults.comparison_operator
  threshold           = local.alarm_defaults.threshold
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "lambda_errors" {
  for_each = var.lambda_error_function_names

  alarm_name          = "${var.name_prefix}-${each.key}-errors"
  alarm_description   = "The ${each.key} Lambda reported errors. Inspect its CloudWatch logs."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = each.value }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = local.alarm_defaults.evaluation_periods
  comparison_operator = local.alarm_defaults.comparison_operator
  threshold           = local.alarm_defaults.threshold
  treat_missing_data  = local.alarm_defaults.treat_missing_data
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

# Whole-project cap. Annual period starting in the first month of the project,
# which outlives the account (plan ends 2027-05). Credits are excluded so the
# alerts track real usage instead of a net cost of zero.
resource "aws_budgets_budget" "project" {
  name              = "${var.name_prefix}-project-total"
  budget_type       = "COST"
  limit_amount      = tostring(var.budget_limit_usd)
  limit_unit        = "USD"
  time_unit         = "ANNUALLY"
  time_period_start = "${var.budget_start}_00:00"

  cost_types {
    include_credit = false
    include_refund = false
  }

  dynamic "notification" {
    for_each = { "50" = "ACTUAL", "80" = "ACTUAL", "100" = "FORECASTED" }
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = tonumber(notification.key)
      threshold_type             = "PERCENTAGE"
      notification_type          = notification.value
      subscriber_email_addresses = [var.alert_email]
    }
  }
}

output "alerts_topic_arn" {
  value = aws_sns_topic.alerts.arn
}
