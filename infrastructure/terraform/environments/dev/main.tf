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
