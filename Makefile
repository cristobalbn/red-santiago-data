# Tareas comunes. Requiere GNU make, Docker y (para AWS) AWS CLI con `aws login`.
.DEFAULT_GOAL := help
# En Windows, usar el bash de Git for Windows en vez de cmd.exe
ifeq ($(OS),Windows_NT)
SHELL := C:/PROGRA~1/Git/bin/bash.exe
endif
.SHELLFLAGS := -ec
.PHONY: help env db-up db-down db-logs db-psql db-reset ingest-test ingest-lint ingest-sample ingest-build processing-test silver-local silver-aws tf-init tf-plan tf-apply tf-fmt

help: ## Lista las tareas disponibles
	@grep -hE '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-12s %s\n", $$1, $$2}'

env: ## Crea .env a partir de .env.example si no existe
	@test -f .env || cp .env.example .env

db-up: env ## Levanta PostgreSQL local y espera a que esté sano
	docker compose up -d --wait postgres

db-down: ## Detiene PostgreSQL local (conserva los datos)
	docker compose stop postgres

db-logs: ## Muestra los logs de PostgreSQL local
	docker compose logs -f postgres

db-psql: ## Abre psql contra la base local
	docker compose exec postgres sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

db-reset: ## BORRA la base local y la recrea vacía
	docker compose down -v
	$(MAKE) db-up

ingest-test: ## Corre los tests de ingesta (usa fixtures, nunca la API en vivo)
	cd ingestion && uv run pytest

ingest-lint: ## Lint y formato del código de ingesta
	cd ingestion && uv run ruff check . && uv run ruff format --check .

ingest-sample: ## Barrido REAL de 3 recorridos hacia data/lake (usar con moderación)
	cd ingestion && uv run python -m rsd_ingestion sweep --lake ../data/lake --limit 3

GLUE_IMAGE := public.ecr.aws/glue/aws-glue-libs:5

processing-test: ## Tests y lint de las transformaciones (sin Spark)
	cd processing && uv run ruff check . && uv run pytest

silver-local: ## Corre bronze->silver en local con la imagen oficial de Glue 5 (data/lake)
	MSYS_NO_PATHCONV=1 docker run --rm 	  -v "$(CURDIR)/processing/src:/home/hadoop/workspace/src" 	  -v "$(CURDIR)/data/lake:/home/hadoop/workspace/lake" 	  -e PYTHONPATH=/home/hadoop/workspace/src --entrypoint spark-submit $(GLUE_IMAGE) 	  /home/hadoop/workspace/src/rsd_processing/jobs/bronze_to_silver.py 	  --source_path /home/hadoop/workspace/lake/bronze/redcl/recorrido/ 	  --target_path /home/hadoop/workspace/lake/silver/

silver-aws: ## Lanza el job de Glue bronze->silver en AWS (~USD 0,02)
	aws glue start-job-run --job-name rsd-dev-bronze-to-silver --query JobRunId --output text

TF_DEV := infrastructure/terraform/environments/dev

ingest-build: ## Empaqueta el zip de las Lambdas de ingesta
	python scripts/build_ingestion_lambda.py

tf-init: ## Inicializa Terraform del entorno dev
	terraform -chdir=$(TF_DEV) init -backend-config=backend.hcl

tf-plan: ingest-build ## Muestra los cambios de infraestructura en dev
	terraform -chdir=$(TF_DEV) plan

tf-apply: ingest-build ## Aplica los cambios de infraestructura en dev
	terraform -chdir=$(TF_DEV) apply

tf-fmt: ## Formatea y valida todo el código Terraform
	terraform fmt -recursive infrastructure/terraform
	terraform -chdir=$(TF_DEV) validate
