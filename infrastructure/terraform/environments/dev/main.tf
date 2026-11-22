terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.73"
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

module "auth" {
  source        = "../../modules/auth"
  name_prefix   = "rsd-${var.environment}"
  admin_email   = var.admin_email
  callback_urls = ["http://localhost:3000/api/auth/callback"]
  logout_urls   = ["http://localhost:3000/"]
}
