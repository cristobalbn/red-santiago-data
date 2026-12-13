resource "aws_iam_role" "dbt_image" {
  name = "rsd-dev-github-dbt-image"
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
          "${local.issuer}:workflow"      = "Publish dbt image"
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "dbt_image" {
  name = "publish-dbt-image"
  role = aws_iam_role.dbt_image.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "GetRegistryToken"
        Effect    = "Allow"
        Action    = "ecr:GetAuthorizationToken"
        Resource  = "*"
        Condition = { StringEquals = { "aws:RequestedRegion" = local.region } }
      },
      {
        Sid    = "PublishDbtImage"
        Effect = "Allow"
        Action = [
          "ecr:BatchCheckLayerAvailability",
          "ecr:BatchGetImage",
          "ecr:CompleteLayerUpload",
          "ecr:DescribeImages",
          "ecr:DescribeRepositories",
          "ecr:InitiateLayerUpload",
          "ecr:PutImage",
          "ecr:UploadLayerPart",
        ]
        Resource = "arn:aws:ecr:${local.region}:${local.account_id}:repository/rsd-dev-dbt"
      },
      {
        Sid      = "ReadSelectedDbtImage"
        Effect   = "Allow"
        Action   = "ssm:GetParameter"
        Resource = "arn:aws:ssm:${local.region}:${local.account_id}:parameter/rsd/dev/dbt/image_tag"
      },
    ]
  })
}

output "dbt_image_role_arn" {
  value = aws_iam_role.dbt_image.arn
}
