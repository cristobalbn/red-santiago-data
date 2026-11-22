# PostgreSQL on RDS (db.t4g.micro, Single-AZ, private). Started for work
# sessions and stopped otherwise: a nightly EventBridge Scheduler call stops it
# (also covering AWS's automatic restart after 7 days stopped).
# The master password lives in SSM Parameter Store (SecureString, free tier)
# instead of Secrets Manager (USD 0.40 per secret per month).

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

variable "name_prefix" {
  type = string
}

variable "vpc_id" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

variable "ssm_prefix" {
  description = "Parameter Store path for app configuration, e.g. /rsd/dev/web"
  type        = string
}

variable "nightly_stop_cron" {
  description = "When to stop the instance, evaluated in America/Santiago"
  type        = string
  default     = "cron(0 2 * * ? *)"
}

locals {
  db_name  = "rsd"
  username = "rsd_admin"
}

resource "random_password" "master" {
  length  = 32
  special = false # avoids URL-encoding issues in DATABASE_URL
}

resource "aws_security_group" "db" {
  name        = "${var.name_prefix}-db"
  description = "PostgreSQL; ingress rules are added per client security group"
  vpc_id      = var.vpc_id
}

resource "aws_db_subnet_group" "this" {
  name       = "${var.name_prefix}-db"
  subnet_ids = var.subnet_ids
}

resource "aws_db_parameter_group" "this" {
  name   = "${var.name_prefix}-pg17"
  family = "postgres17"

  parameter {
    name         = "rds.force_ssl"
    value        = "1"
    apply_method = "pending-reboot" # what AWS records for it; avoids a perpetual diff
  }
}

resource "aws_db_instance" "this" {
  identifier                   = "${var.name_prefix}-db"
  engine                       = "postgres"
  engine_version               = "17"
  instance_class               = "db.t4g.micro"
  allocated_storage            = 20
  storage_type                 = "gp3"
  storage_encrypted            = true # AWS-managed key, no KMS cost
  db_name                      = local.db_name
  username                     = local.username
  password                     = random_password.master.result
  db_subnet_group_name         = aws_db_subnet_group.this.name
  vpc_security_group_ids       = [aws_security_group.db.id]
  parameter_group_name         = aws_db_parameter_group.this.name
  publicly_accessible          = false
  multi_az                     = false
  backup_retention_period      = 1
  auto_minor_version_upgrade   = true
  performance_insights_enabled = false
  deletion_protection          = true
  skip_final_snapshot          = false
  final_snapshot_identifier    = "${var.name_prefix}-db-final"
  apply_immediately            = true

  lifecycle {
    ignore_changes = [engine_version] # minor upgrades are automatic
  }
}

resource "aws_ssm_parameter" "database_url" {
  name  = "${var.ssm_prefix}/DATABASE_URL"
  type  = "SecureString"
  value = "postgresql://${local.username}:${random_password.master.result}@${aws_db_instance.this.address}:${aws_db_instance.this.port}/${local.db_name}"
}

# ---------------------------------------------------------------- nightly stop

data "aws_iam_policy_document" "scheduler_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "stopper" {
  name               = "${var.name_prefix}-db-nightly-stop"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json
}

resource "aws_iam_role_policy" "stopper" {
  role = aws_iam_role.stopper.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "rds:StopDBInstance"
      Resource = aws_db_instance.this.arn
    }]
  })
}

# Universal target: calls the RDS API directly, no Lambda needed. If the
# instance is already stopped the call fails harmlessly (no retries).
resource "aws_scheduler_schedule" "nightly_stop" {
  name                         = "${var.name_prefix}-db-nightly-stop"
  schedule_expression          = var.nightly_stop_cron
  schedule_expression_timezone = "America/Santiago"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = "arn:aws:scheduler:::aws-sdk:rds:stopDBInstance"
    role_arn = aws_iam_role.stopper.arn
    input    = jsonencode({ DbInstanceIdentifier = aws_db_instance.this.identifier })
    retry_policy {
      maximum_retry_attempts = 0
    }
  }
}

output "instance_id" {
  value = aws_db_instance.this.identifier
}

output "security_group_id" {
  value = aws_security_group.db.id
}

output "port" {
  value = aws_db_instance.this.port
}

output "database_url_parameter" {
  value = aws_ssm_parameter.database_url.name
}
