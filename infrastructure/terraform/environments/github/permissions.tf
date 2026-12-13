locals {
  state_bucket   = "arn:aws:s3:::rsd-tfstate-${local.account_id}"
  state_object   = "${local.state_bucket}/dev/terraform.tfstate"
  lake_bucket    = "arn:aws:s3:::rsd-dev-datalake-${local.account_id}"
  ec2            = "arn:aws:ec2:${local.region}:${local.account_id}"
  cloudfront     = "arn:aws:cloudfront::${local.account_id}"
  web_role       = "arn:aws:iam::${local.account_id}:role/rsd-dev-web"
  web_lambda     = "arn:aws:lambda:${local.region}:${local.account_id}:function:rsd-dev-web"
  web_logs       = "arn:aws:logs:${local.region}:${local.account_id}:log-group:/aws/lambda/rsd-dev-web"
  web_parameters = "arn:aws:ssm:${local.region}:${local.account_id}:parameter/rsd/dev/web"
  nat_request_tags = {
    "aws:RequestTag/Project"     = local.tags.Project
    "aws:RequestTag/Environment" = local.tags.Environment
    "aws:RequestTag/ManagedBy"   = local.tags.ManagedBy
    "aws:RequestTag/Name"        = "rsd-dev-nat"
  }
  nat_resource_tags = {
    "aws:ResourceTag/Project"     = local.tags.Project
    "aws:ResourceTag/Environment" = local.tags.Environment
    "aws:ResourceTag/ManagedBy"   = local.tags.ManagedBy
    "aws:ResourceTag/Name"        = "rsd-dev-nat"
  }
}

# These APIs have no resource ARN at authorization time.
data "aws_iam_policy_document" "unscoped_apis" {
  statement {
    sid = "RegionalDiscovery"
    actions = [
      "ec2:DescribeAvailabilityZones", "ec2:DescribeImages", "ec2:DescribeInstanceAttribute",
      "ec2:DescribeInstanceCreditSpecifications", "ec2:DescribeInstances", "ec2:DescribeInstanceTypes",
      "ec2:DescribeNetworkInterfaces", "ec2:DescribeRouteTables", "ec2:DescribeSecurityGroupRules",
      "ec2:DescribeSecurityGroups", "ec2:DescribeSubnets", "ec2:DescribeTags",
      "ec2:DescribeVolumes", "ec2:DescribeVpcAttribute", "ec2:DescribeVpcs",
      "ecr:GetAuthorizationToken", "logs:DescribeLogGroups", "rds:DescribeDBInstances",
      "ssm:DescribeParameters",
    ]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "aws:RequestedRegion"
      values   = [local.region]
    }
  }

  statement {
    sid       = "ListWebDistributions"
    actions   = ["cloudfront:ListDistributions"]
    resources = ["*"]
  }

  statement {
    sid       = "CreateTaggedCloudFrontResources"
    actions   = ["cloudfront:CreateDistribution", "cloudfront:CreateFunction"]
    resources = ["*"]

    dynamic "condition" {
      for_each = local.tags
      content {
        test     = "StringEquals"
        variable = "aws:RequestTag/${condition.key}"
        values   = [condition.value]
      }
    }
  }
}

data "aws_iam_policy_document" "deploy" {
  source_policy_documents = [data.aws_iam_policy_document.unscoped_apis.json, jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "LocateDevState"
        Effect   = "Allow"
        Action   = ["s3:ListBucket", "s3:GetBucketLocation"]
        Resource = local.state_bucket
      },
      {
        Sid      = "ReadAndWriteDevState"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject"]
        Resource = [local.state_object, "${local.state_object}.tflock"]
      },
      {
        Sid      = "ReleaseDevStateLock"
        Effect   = "Allow"
        Action   = "s3:DeleteObject"
        Resource = "${local.state_object}.tflock"
      },
      {
        Sid    = "ReadLakeBucketForTerraform"
        Effect = "Allow"
        Action = [
          "s3:GetAccelerateConfiguration", "s3:GetBucketAcl", "s3:GetBucketCORS",
          "s3:GetBucketLocation", "s3:GetBucketLogging", "s3:GetBucketObjectLockConfiguration", "s3:GetBucketPolicy",
          "s3:GetBucketPublicAccessBlock", "s3:GetBucketRequestPayment", "s3:GetBucketTagging",
          "s3:GetBucketVersioning", "s3:GetBucketWebsite", "s3:GetEncryptionConfiguration",
          "s3:GetLifecycleConfiguration", "s3:GetReplicationConfiguration", "s3:ListBucket",
        ]
        Resource = local.lake_bucket
      },
      {
        Sid    = "PushWebImage"
        Effect = "Allow"
        Action = [
          "ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload",
          "ecr:DescribeImages", "ecr:DescribeRepositories", "ecr:GetDownloadUrlForLayer", "ecr:GetRepositoryPolicy",
          "ecr:InitiateLayerUpload", "ecr:ListTagsForResource", "ecr:PutImage",
          "ecr:UploadLayerPart",
        ]
        Resource = "arn:aws:ecr:${local.region}:${local.account_id}:repository/rsd-dev-web"
      },
      {
        Sid      = "StartStopDevDatabase"
        Effect   = "Allow"
        Action   = ["rds:StartDBInstance", "rds:StopDBInstance", "rds:ListTagsForResource"]
        Resource = "arn:aws:rds:${local.region}:${local.account_id}:db:rsd-dev-db"
      },
      {
        Sid      = "ReadAndUpdateCognitoCallbacks"
        Effect   = "Allow"
        Action   = ["cognito-idp:DescribeUserPool", "cognito-idp:GetUserPoolMfaConfig", "cognito-idp:DescribeUserPoolClient", "cognito-idp:UpdateUserPoolClient"]
        Resource = one(data.aws_cognito_user_pools.dev.arns)
      },
      {
        Sid      = "ReadDeploymentParameters"
        Effect   = "Allow"
        Action   = "ssm:GetParameter"
        Resource = ["${local.web_parameters}/BOOTSTRAP_ADMIN_EMAIL", "arn:aws:ssm:${local.region}::parameter/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64"]
      },
      {
        Sid      = "ReadDbtImageTag"
        Effect   = "Allow"
        Action   = ["ssm:GetParameter", "ssm:ListTagsForResource"]
        Resource = "arn:aws:ssm:${local.region}:${local.account_id}:parameter/rsd/dev/dbt/image_tag"
      },
      {
        Sid      = "ManageWebUrlParameter"
        Effect   = "Allow"
        Action   = ["ssm:AddTagsToResource", "ssm:RemoveTagsFromResource", "ssm:ListTagsForResource", "ssm:PutParameter", "ssm:GetParameter", "ssm:DeleteParameter"]
        Resource = "${local.web_parameters}/APP_URL"
      },
      {
        Sid      = "ReadWebExecutionRole"
        Effect   = "Allow"
        Action   = ["iam:GetRole", "iam:GetRolePolicy", "iam:ListAttachedRolePolicies", "iam:ListRolePolicies"]
        Resource = local.web_role
      },
      {
        Sid       = "PassOnlyWebRoleToLambda"
        Effect    = "Allow"
        Action    = "iam:PassRole"
        Resource  = local.web_role
        Condition = { StringEquals = { "iam:PassedToService" = "lambda.amazonaws.com" } }
      },
      {
        Sid    = "ManageWebFunction"
        Effect = "Allow"
        Action = [
          "lambda:AddPermission", "lambda:CreateFunction", "lambda:CreateFunctionUrlConfig",
          "lambda:DeleteFunction", "lambda:DeleteFunctionUrlConfig", "lambda:GetFunction",
          "lambda:GetFunctionCodeSigningConfig", "lambda:GetFunctionConfiguration",
          "lambda:GetFunctionUrlConfig", "lambda:GetPolicy", "lambda:ListTags",
          "lambda:ListVersionsByFunction", "lambda:RemovePermission", "lambda:TagResource",
          "lambda:UntagResource", "lambda:UpdateFunctionCode", "lambda:UpdateFunctionConfiguration",
          "lambda:UpdateFunctionUrlConfig",
        ]
        Resource = [local.web_lambda, "${local.web_lambda}:*"]
      },
      {
        Sid      = "ReadWebLogGroup"
        Effect   = "Allow"
        Action   = ["logs:ListTagsForResource", "logs:ListTagsLogGroup"]
        Resource = [local.web_logs, "${local.web_logs}:*"]
      },
      {
        Sid      = "TagWebDistributionAtCreation"
        Effect   = "Allow"
        Action   = "cloudfront:TagResource"
        Resource = "${local.cloudfront}:distribution/*"
        Condition = {
          StringEquals = { "aws:RequestTag/Project" = local.tags.Project, "aws:RequestTag/Environment" = local.tags.Environment }
        }
      },
      {
        # Terraform polls GetDistribution after deletion, when resource tags
        # no longer exist. It needs the service's not-found response.
        Sid      = "ReadDistributionDuringDeletion"
        Effect   = "Allow"
        Action   = "cloudfront:GetDistribution"
        Resource = "${local.cloudfront}:distribution/*"
      },
      {
        Sid    = "ManageProjectDistributions"
        Effect = "Allow"
        Action = [
          "cloudfront:DeleteDistribution", "cloudfront:GetDistributionConfig",
          "cloudfront:ListTagsForResource", "cloudfront:UpdateDistribution",
        ]
        Resource = "${local.cloudfront}:distribution/*"
        Condition = {
          StringEquals = { "aws:ResourceTag/Project" = local.tags.Project, "aws:ResourceTag/Environment" = local.tags.Environment }
        }
      },
      {
        Sid    = "ManageForwardedHostFunction"
        Effect = "Allow"
        Action = [
          "cloudfront:DeleteFunction", "cloudfront:DescribeFunction",
          "cloudfront:GetFunction", "cloudfront:ListTagsForResource", "cloudfront:PublishFunction",
          "cloudfront:TagResource", "cloudfront:UntagResource", "cloudfront:UpdateFunction",
        ]
        Resource = "${local.cloudfront}:function/rsd-dev-forwarded-host"
      },
      {
        Sid      = "UseDevNetworkForNat"
        Effect   = "Allow"
        Action   = "ec2:RunInstances"
        Resource = "${local.ec2}:subnet/${data.aws_subnet.public.id}"
      },
      {
        Sid       = "LaunchOnlyAmazonImages"
        Effect    = "Allow"
        Action    = "ec2:RunInstances"
        Resource  = "arn:aws:ec2:${local.region}::image/*"
        Condition = { StringEquals = { "ec2:Owner" = "amazon" } }
      },
      {
        # IfExists: a key EC2 does not send for the AMI's own root disk cannot block the NAT.
        Sid      = "LaunchOnlySmallGp3Volumes"
        Effect   = "Allow"
        Action   = "ec2:RunInstances"
        Resource = "${local.ec2}:volume/*"
        Condition = {
          StringEqualsIfExists = { "ec2:VolumeType" = "gp3" }
          NumericLessThanEqualsIfExists = {
            "ec2:VolumeSize"       = "30"
            "ec2:VolumeIops"       = "3000"
            "ec2:VolumeThroughput" = "125"
          }
        }
      },
      {
        Sid       = "UseNatSecurityGroupForLaunch"
        Effect    = "Allow"
        Action    = "ec2:RunInstances"
        Resource  = "${local.ec2}:security-group/*"
        Condition = { StringEquals = local.nat_resource_tags }
      },
      {
        Sid       = "CreateNatNetworkInterface"
        Effect    = "Allow"
        Action    = "ec2:RunInstances"
        Resource  = "${local.ec2}:network-interface/*"
        Condition = { ArnEquals = { "ec2:Vpc" = data.aws_vpc.dev.arn } }
      },
      {
        Sid      = "LaunchOnlyTaggedMicroNat"
        Effect   = "Allow"
        Action   = "ec2:RunInstances"
        Resource = "${local.ec2}:instance/*"
        Condition = {
          StringEquals = merge(local.nat_request_tags, { "ec2:InstanceType" = "t4g.micro" })
        }
      },
      {
        Sid       = "TagNatAtCreation"
        Effect    = "Allow"
        Action    = "ec2:CreateTags"
        Resource  = ["${local.ec2}:instance/*", "${local.ec2}:security-group/*"]
        Condition = { StringEquals = merge(local.nat_request_tags, { "ec2:CreateAction" = ["RunInstances", "CreateSecurityGroup"] }) }
      },
      {
        Sid      = "TagNatRootVolumeAtLaunch"
        Effect   = "Allow"
        Action   = "ec2:CreateTags"
        Resource = "${local.ec2}:volume/*"
        Condition = {
          StringEquals = {
            "ec2:CreateAction"           = "RunInstances"
            "aws:RequestTag/Project"     = local.tags.Project
            "aws:RequestTag/Environment" = local.tags.Environment
            "aws:RequestTag/ManagedBy"   = local.tags.ManagedBy
          }
        }
      },
      {
        Sid      = "UseDevVpcForNatSecurityGroup"
        Effect   = "Allow"
        Action   = "ec2:CreateSecurityGroup"
        Resource = data.aws_vpc.dev.arn
      },
      {
        Sid       = "CreateTaggedNatSecurityGroup"
        Effect    = "Allow"
        Action    = "ec2:CreateSecurityGroup"
        Resource  = "${local.ec2}:security-group/*"
        Condition = { StringEquals = local.nat_request_tags }
      },
      {
        Sid       = "ManageNatInstance"
        Effect    = "Allow"
        Action    = ["ec2:ModifyInstanceAttribute", "ec2:TerminateInstances"]
        Resource  = "${local.ec2}:instance/*"
        Condition = { StringEquals = local.nat_resource_tags }
      },
      {
        Sid       = "ManageNatSecurityGroup"
        Effect    = "Allow"
        Action    = ["ec2:AuthorizeSecurityGroupEgress", "ec2:AuthorizeSecurityGroupIngress", "ec2:DeleteSecurityGroup", "ec2:RevokeSecurityGroupEgress", "ec2:RevokeSecurityGroupIngress"]
        Resource  = "${local.ec2}:security-group/*"
        Condition = { StringEquals = local.nat_resource_tags }
      },
      {
        Sid      = "ManageDevPrivateRoute"
        Effect   = "Allow"
        Action   = ["ec2:CreateRoute", "ec2:ReplaceRoute", "ec2:DeleteRoute"]
        Resource = data.aws_route_table.private.arn
      },
    ]
  })]
}

resource "aws_iam_role_policy" "deploy" {
  name   = "web-session"
  role   = aws_iam_role.deploy.id
  policy = data.aws_iam_policy_document.deploy.json
}

# Inline policies of a role share 10,240 characters and `web-session` is nearly
# full, so later permissions go in managed policies.
resource "aws_iam_policy" "web_assets" {
  name = "rsd-dev-github-web-assets"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "UploadBuildAssets"
        Effect   = "Allow"
        Action   = "s3:PutObject"
        Resource = "arn:aws:s3:::rsd-dev-web-assets-${local.account_id}/_next/static/*"
      },
      {
        Sid      = "ReadOriginAccessControl"
        Effect   = "Allow"
        Action   = "cloudfront:GetOriginAccessControl"
        Resource = "${local.cloudfront}:origin-access-control/*"
      },
    ]
  })
}

resource "aws_iam_role_policy_attachment" "web_assets" {
  role       = aws_iam_role.deploy.name
  policy_arn = aws_iam_policy.web_assets.arn
}
