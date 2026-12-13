# Bootstrap GitHub federation after the persistent dev environment exists.
terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.73"
    }
  }

  backend "s3" {
    key          = "github/terraform.tfstate"
    region       = "us-east-2"
    use_lockfile = true
    encrypt      = true
  }
}

provider "aws" {
  region = local.region
  default_tags {
    tags = local.tags
  }
}

locals {
  region = "us-east-2"
  tags = {
    Project     = "red-santiago-data"
    Environment = "dev"
    ManagedBy   = "terraform"
  }
  account_id = data.aws_caller_identity.current.account_id
  issuer     = "token.actions.githubusercontent.com"
  subject    = "repo:cristobalbn@317181307/red-santiago-data@1494544582:ref:refs/heads/main"
}

data "aws_caller_identity" "current" {}

data "aws_vpc" "dev" {
  tags = merge(local.tags, { Name = "rsd-dev-vpc" })
}

data "aws_subnet" "public" {
  vpc_id = data.aws_vpc.dev.id
  tags   = merge(local.tags, { Name = "rsd-dev-public-a" })
}

data "aws_route_table" "private" {
  vpc_id = data.aws_vpc.dev.id
  tags   = merge(local.tags, { Name = "rsd-dev-private" })
}

data "aws_cognito_user_pools" "dev" {
  name = "rsd-dev-users"
}

# El proveedor OIDC es unico por cuenta y ya existe: solo se lee.
data "aws_iam_openid_connect_provider" "github" {
  url = "https://${local.issuer}"
}

resource "aws_iam_role" "deploy" {
  name = "rsd-dev-github-web-deploy"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = data.aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "${local.issuer}:aud"           = "sts.amazonaws.com"
          "${local.issuer}:sub"           = local.subject
          "${local.issuer}:repository_id" = "1494544582"
          "${local.issuer}:workflow"      = "Dev web session"
        }
      }
    }]
  })
}

output "deploy_role_arn" {
  value = aws_iam_role.deploy.arn
}
