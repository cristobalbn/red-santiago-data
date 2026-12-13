# Tareas comunes. Requiere GNU make, Docker y (para AWS) AWS CLI con `aws login`.
.DEFAULT_GOAL := help
# En Windows, usar el bash de Git for Windows en vez de cmd.exe
ifeq ($(OS),Windows_NT)
SHELL := C:/PROGRA~1/Git/bin/bash.exe
endif
.SHELLFLAGS := -ec
.PHONY: help env db-up db-down db-logs db-psql db-reset ingest-test ingest-lint ingest-sample ingest-build processing-test silver-aws gold-build dbt-image pipeline-run pipeline-publish web-install web-dev web-check db-migrate dev-up dev-down tf-init tf-plan tf-apply tf-fmt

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

processing-test: ## Tests y lint de las transformaciones (sin Spark)
	cd processing && uv run ruff check . && uv run pytest

silver-aws: ## Lanza el job de Glue bronze->silver en AWS (~USD 0,02)
	aws glue start-job-run --job-name rsd-dev-bronze-to-silver --query JobRunId --output text

gold-build: ## Construye y testea Gold con dbt sobre Athena y publica los resultados de calidad (requiere aws login)
	cd processing/dbt && export AWS_ACCOUNT_ID=$$(aws sts get-caller-identity --query Account --output text) && (uv run dbt build --profiles-dir . ; status=$$? ; uv run python scripts/export_dq.py ; exit $$status)

dbt-image: ingest-build ## Construye y publica la imagen de dbt (Gold) y aplica la orquestación diaria
	bash scripts/dbt-image.sh

pipeline-run: ## Lanza la orquestación diaria ahora (FORCE=1 reconstruye Silver/Gold aunque no haya cambios)
	aws stepfunctions start-execution --region us-east-2 \
	  --state-machine-arn $$(terraform -chdir=$(TF_DEV) output -json orchestration | python -c "import json,sys;print(json.load(sys.stdin)['state_machine'])") \
	  --input '{"force": $(if $(FORCE),true,false)}' --query executionArn --output text

pipeline-publish: ## Publica solo la capa de servicio (serving/network) con los datos actuales de Gold
	aws lambda invoke --region us-east-2 --function-name rsd-dev-serving-publisher /dev/stdout

web-install: ## Instala dependencias de la app web
	cd web && npm ci

web-dev: db-up ## Levanta la app web en modo desarrollo (http://localhost:3000)
	cd web && npm run dev

web-check: ## Lint, tipos y tests de la app web
	cd web && npm run lint && npm run typecheck && npm test

db-migrate: db-up ## Aplica las migraciones de Drizzle a la base local
	cd web && npx drizzle-kit migrate

dev-up: ## Inicia una sesión en AWS: RDS, imagen web y capa web (NAT, Lambda, CloudFront)
	bash scripts/dev-up.sh

dev-down: ## Termina la sesión: destruye la capa web y detiene RDS (conserva los datos)
	bash scripts/dev-down.sh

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
