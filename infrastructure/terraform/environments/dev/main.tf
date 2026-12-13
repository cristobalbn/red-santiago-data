terraform {
  required_version = ">= 1.10"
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

  backend "s3" {
    key          = "dev/terraform.tfstate"
    region       = "us-east-2"
    use_lockfile = true
    encrypt      = true
    # bucket is passed at init time: -backend-config="bucket=<state bucket>"
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project     = "red-santiago-data"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id
}

module "data_lake" {
  source        = "../../modules/data_lake"
  name          = "rsd-${var.environment}-datalake-${local.account_id}"
  force_destroy = false
}

module "ingestion" {
  source               = "../../modules/ingestion"
  name_prefix          = "rsd-${var.environment}"
  data_lake_bucket     = module.data_lake.bucket_name
  data_lake_bucket_arn = module.data_lake.bucket_arn
  lambda_zip           = "${path.root}/../../../../ingestion/build/lambda.zip"
  schedule_enabled     = var.ingestion_schedule_enabled
}

module "processing" {
  source               = "../../modules/processing"
  name_prefix          = "rsd-${var.environment}"
  data_lake_bucket     = module.data_lake.bucket_name
  data_lake_bucket_arn = module.data_lake.bucket_arn
  processing_src_dir   = "${path.root}/../../../../processing/src"
}

module "orchestration" {
  source                 = "../../modules/orchestration"
  name_prefix            = "rsd-${var.environment}"
  data_lake_bucket       = module.data_lake.bucket_name
  data_lake_bucket_arn   = module.data_lake.bucket_arn
  processing_src_dir     = "${path.root}/../../../../processing/src"
  athena_workgroup       = module.processing.athena_workgroup
  silver_database        = module.processing.silver_database
  gold_database          = module.processing.gold_database
  glue_job_name          = module.processing.glue_job_name
  finalizer_function_arn = module.ingestion.finalizer_function_arn
  lambda_zip             = "${path.root}/../../../../ingestion/build/lambda.zip"
  planner_function_arn   = module.ingestion.planner_function_arn
  routes_queue_url       = module.ingestion.routes_queue_url
  routes_queue_arn       = module.ingestion.routes_queue_arn
  schedule_enabled       = var.ingestion_schedule_enabled
}

module "monitoring" {
  source                = "../../modules/monitoring"
  name_prefix           = "rsd-${var.environment}"
  alert_email           = var.admin_email
  pipeline_enabled      = module.orchestration.pipeline_enabled
  state_machine_arn     = module.orchestration.state_machine_arn
  dlq_name              = module.ingestion.dlq_name
  planner_function_name = module.ingestion.planner_function_name
  lambda_error_function_names = merge(
    {
      finalizer = module.ingestion.finalizer_function_name
      publisher = module.orchestration.publisher_function_name
      web       = module.web.function_name
    },
    module.orchestration.pipeline_enabled ? {
      dbt-gold = module.orchestration.dbt_function_name
      operator = module.orchestration.operator_function_name
    } : {},
  )
}

module "auth" {
  source      = "../../modules/auth"
  name_prefix = "rsd-${var.environment}"
  admin_email = var.admin_email
  # The CloudFront URL exists only while the web layer is up (make dev-up).
  callback_urls = concat(["http://localhost:3000/api/auth/callback"], module.web.app_url == null ? [] : ["${module.web.app_url}/api/auth/callback"])
  logout_urls   = concat(["http://localhost:3000/"], module.web.app_url == null ? [] : ["${module.web.app_url}/"])
}

locals {
  ssm_prefix = "/rsd/${var.environment}/web"
}

module "network" {
  source      = "../../modules/network"
  name_prefix = "rsd-${var.environment}"
}

module "database" {
  source      = "../../modules/database"
  name_prefix = "rsd-${var.environment}"
  vpc_id      = module.network.vpc_id
  subnet_ids  = module.network.private_subnet_ids
  ssm_prefix  = local.ssm_prefix
}

# Web secrets in Parameter Store (SecureString with the AWS-managed key: free).
resource "random_password" "session_secret" {
  length  = 48
  special = false
}

resource "aws_ssm_parameter" "web_secret" {
  for_each = {
    AUTH_ISSUER           = module.auth.issuer
    AUTH_DOMAIN           = module.auth.domain
    AUTH_CLIENT_ID        = module.auth.client_id
    AUTH_CLIENT_SECRET    = module.auth.client_secret
    AUTH_SESSION_SECRET   = random_password.session_secret.result
    BOOTSTRAP_ADMIN_EMAIL = var.admin_email
  }
  name  = "${local.ssm_prefix}/${each.key}"
  type  = "SecureString"
  value = each.value
}

module "web" {
  source                 = "../../modules/web"
  name_prefix            = "rsd-${var.environment}"
  enabled                = var.web_enabled
  image_tag              = var.web_image_tag
  vpc_id                 = module.network.vpc_id
  vpc_cidr               = module.network.vpc_cidr
  public_subnet_id       = module.network.public_subnet_id
  private_subnet_ids     = module.network.private_subnet_ids
  private_route_table_id = module.network.private_route_table_id
  db_security_group_id   = module.database.security_group_id
  ssm_prefix             = local.ssm_prefix
  data_lake_bucket       = module.data_lake.bucket_name
  data_lake_bucket_arn   = module.data_lake.bucket_arn
  user_pool_arn          = module.auth.user_pool_arn
  operator_function_arn  = module.orchestration.operator_function_arn
  operator_function_name = module.orchestration.operator_function_name
  chat_enabled           = var.chat_enabled
  athena_workgroup       = module.processing.athena_workgroup
  glue_job_name          = module.processing.glue_job_name
  silver_database        = module.processing.silver_database
  gold_database          = module.processing.gold_database
  monitored_queue_arns   = [module.ingestion.routes_queue_arn, module.ingestion.dlq_arn]
}
