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
