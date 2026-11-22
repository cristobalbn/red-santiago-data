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
