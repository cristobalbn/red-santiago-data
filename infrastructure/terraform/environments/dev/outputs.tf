output "data_lake_bucket" {
  value = module.data_lake.bucket_name
}

output "ingestion" {
  value = {
    planner = module.ingestion.planner_function_name
    fetcher = module.ingestion.fetcher_function_name
    queue   = module.ingestion.routes_queue_url
    dlq     = module.ingestion.dlq_url
  }
}

output "processing" {
  value = {
    glue_job         = module.processing.glue_job_name
    silver_database  = module.processing.silver_database
    gold_database    = module.processing.gold_database
    athena_workgroup = module.processing.athena_workgroup
  }
}

output "orchestration" {
  value = {
    state_machine       = module.orchestration.state_machine_arn
    publisher           = module.orchestration.publisher_function_name
    dbt_repository      = module.orchestration.dbt_repository_url
    dbt_image_parameter = module.orchestration.dbt_image_tag_parameter
  }
}

output "auth" {
  value = {
    user_pool_id = module.auth.user_pool_id
    client_id    = module.auth.client_id
    issuer       = module.auth.issuer
    domain       = module.auth.domain
  }
}

output "auth_client_secret" {
  value     = module.auth.client_secret
  sensitive = true
}

output "database" {
  value = {
    instance_id = module.database.instance_id
    url_param   = module.database.database_url_parameter
  }
}

output "web" {
  value = {
    ecr_repository = module.web.ecr_repository_url
    assets_bucket  = module.web.assets_bucket
    app_url        = module.web.app_url
  }
}
