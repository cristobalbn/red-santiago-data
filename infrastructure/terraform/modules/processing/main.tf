# Processing: Glue job bronze -> silver, Glue Data Catalog databases and an
# Athena workgroup with a hard per-query scan limit.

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

variable "athena_bytes_scanned_cutoff" {
  description = "Per-query scan limit in bytes (cost guardrail)"
  type        = number
  default     = 1073741824 # 1 GiB = USD 0.005 max per query
}

variable "log_retention_days" {
  type    = number
  default = 14
}

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  db_silver   = replace("${var.name_prefix}_silver", "-", "_")
  db_gold     = replace("${var.name_prefix}_gold", "-", "_")
  catalog_arn = "arn:aws:glue:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}"
  artifacts   = "artifacts/glue"
}

# ---------------------------------------------------------------- catalog

resource "aws_glue_catalog_database" "silver" {
  name         = local.db_silver
  description  = "Normalized red.cl data, every bronze version (Parquet)"
  location_uri = "s3://${var.data_lake_bucket}/silver/"
}

resource "aws_glue_catalog_database" "gold" {
  name         = local.db_gold
  description  = "Analytical models built with dbt on Athena"
  location_uri = "s3://${var.data_lake_bucket}/gold/"
}

# ---------------------------------------------------------------- job code

resource "aws_s3_object" "job_script" {
  bucket = var.data_lake_bucket
  key    = "${local.artifacts}/bronze_to_silver.py"
  source = "${var.processing_src_dir}/rsd_processing/jobs/bronze_to_silver.py"
  etag   = filemd5("${var.processing_src_dir}/rsd_processing/jobs/bronze_to_silver.py")
}

# Zipped with the package folder at the root so `import rsd_processing` works.
data "archive_file" "processing_pkg" {
  type        = "zip"
  output_path = "${path.root}/.build/rsd_processing_pkg.zip"
  dynamic "source" {
    for_each = fileset("${var.processing_src_dir}/rsd_processing", "**/*.py")
    content {
      content  = file("${var.processing_src_dir}/rsd_processing/${source.value}")
      filename = "rsd_processing/${source.value}"
    }
  }
}

resource "aws_s3_object" "job_lib" {
  bucket = var.data_lake_bucket
  key    = "${local.artifacts}/rsd_processing.zip"
  source = data.archive_file.processing_pkg.output_path
  etag   = data.archive_file.processing_pkg.output_md5
}

# ---------------------------------------------------------------- IAM

data "aws_iam_policy_document" "glue_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["glue.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "glue_job" {
  statement {
    sid     = "ReadBronzeAndArtifacts"
    actions = ["s3:GetObject"]
    resources = [
      "${var.data_lake_bucket_arn}/bronze/redcl/recorrido/*",
      "${var.data_lake_bucket_arn}/${local.artifacts}/*",
    ]
  }
  statement {
    sid       = "WriteSilver"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    # "silver*" also covers the "silver_$folder$" marker Hadoop writes when overwriting tables.
    resources = ["${var.data_lake_bucket_arn}/silver*"]
  }
  statement {
    sid       = "ListLake"
    actions   = ["s3:ListBucket"]
    resources = [var.data_lake_bucket_arn]
  }
  statement {
    sid = "SilverCatalog"
    actions = [
      "glue:GetDatabase", "glue:GetDatabases", "glue:GetTable", "glue:GetTables",
      "glue:CreateTable", "glue:UpdateTable", "glue:DeleteTable",
      "glue:GetPartition", "glue:GetPartitions", "glue:BatchGetPartition",
      "glue:GetUserDefinedFunctions",
    ]
    resources = [
      "${local.catalog_arn}:catalog",
      "${local.catalog_arn}:database/${local.db_silver}",
      "${local.catalog_arn}:table/${local.db_silver}/*",
      "${local.catalog_arn}:database/default",
    ]
  }
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:*:*:log-group:/aws-glue/*"]
  }
  statement {
    sid       = "Metrics"
    actions   = ["cloudwatch:PutMetricData"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "cloudwatch:namespace"
      values   = ["Glue"]
    }
  }
}

resource "aws_iam_role" "glue_job" {
  name               = "${var.name_prefix}-glue-bronze-to-silver"
  assume_role_policy = data.aws_iam_policy_document.glue_assume.json
}

resource "aws_iam_role_policy" "glue_job" {
  role   = aws_iam_role.glue_job.id
  policy = data.aws_iam_policy_document.glue_job.json
}

# ---------------------------------------------------------------- job

resource "aws_cloudwatch_log_group" "glue" {
  for_each          = toset(["/aws-glue/jobs/output", "/aws-glue/jobs/error", "/aws-glue/jobs/logs-v2"])
  name              = each.value
  retention_in_days = var.log_retention_days
}

resource "aws_glue_job" "bronze_to_silver" {
  name              = "${var.name_prefix}-bronze-to-silver"
  role_arn          = aws_iam_role.glue_job.arn
  glue_version      = "5.0"
  worker_type       = "G.1X"
  number_of_workers = 2 # minimum for Spark
  execution_class   = "FLEX"
  timeout           = 10 # minutes; hard stop against runaway cost
  max_retries       = 0

  command {
    name            = "glueetl"
    script_location = "s3://${var.data_lake_bucket}/${aws_s3_object.job_script.key}"
    python_version  = "3"
  }

  default_arguments = {
    "--extra-py-files"          = "s3://${var.data_lake_bucket}/${aws_s3_object.job_lib.key}"
    "--source_path"             = "s3://${var.data_lake_bucket}/bronze/redcl/recorrido/"
    "--target_path"             = "s3://${var.data_lake_bucket}/silver/"
    "--catalog_database"        = aws_glue_catalog_database.silver.name
    "--enable-glue-datacatalog" = "true"
    "--job-language"            = "python"
  }

  execution_property {
    max_concurrent_runs = 1
  }

  depends_on = [aws_cloudwatch_log_group.glue]
}

# ---------------------------------------------------------------- Athena

resource "aws_athena_workgroup" "main" {
  name          = var.name_prefix
  force_destroy = true

  configuration {
    # Not enforced: dbt must write Gold tables to s3://<lake>/gold/. When enforced,
    # Athena puts CTAS data under the results location, which expires after 7 days.
    # The per-query scan cutoff below still applies.
    enforce_workgroup_configuration    = false
    publish_cloudwatch_metrics_enabled = false
    bytes_scanned_cutoff_per_query     = var.athena_bytes_scanned_cutoff

    result_configuration {
      output_location = "s3://${var.data_lake_bucket}/athena-results/"
      encryption_configuration {
        encryption_option = "SSE_S3"
      }
    }
  }
}

output "glue_job_name" {
  value = aws_glue_job.bronze_to_silver.name
}

output "silver_database" {
  value = aws_glue_catalog_database.silver.name
}

output "gold_database" {
  value = aws_glue_catalog_database.gold.name
}

output "athena_workgroup" {
  value = aws_athena_workgroup.main.name
}
