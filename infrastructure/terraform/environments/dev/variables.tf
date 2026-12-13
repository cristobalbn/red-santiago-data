variable "region" {
  description = "Only region allowed for this account"
  type        = string
  default     = "us-east-2"

  validation {
    condition     = var.region == "us-east-2"
    error_message = "This account only allows us-east-2."
  }
}

variable "environment" {
  type    = string
  default = "dev"
}

variable "ingestion_schedule_enabled" {
  description = "Run the daily red.cl sweep at 04:00 America/Santiago"
  type        = bool
  default     = true
}

variable "admin_email" {
  description = "Initial platform administrator (set in terraform.tfvars, not committed)"
  type        = string
  sensitive   = true
}

variable "web_enabled" {
  description = "Session-scoped web layer (NAT, Lambda, CloudFront). Set by make dev-up / dev-down."
  type        = bool
  default     = false
}

variable "web_image_tag" {
  description = "Web image tag in ECR. Set by make dev-up."
  type        = string
  default     = ""
}

variable "chat_enabled" {
  description = "Whether the web app offers the assistant. It has its own budget of USD 1 a month (decision 037)."
  type        = bool
  default     = true
}
