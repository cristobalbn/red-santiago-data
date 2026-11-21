# Tareas comunes. Requiere GNU make, Docker y (para AWS) AWS CLI con `aws login`.
.DEFAULT_GOAL := help
# En Windows, usar el bash de Git for Windows en vez de cmd.exe
ifeq ($(OS),Windows_NT)
SHELL := C:/PROGRA~1/Git/bin/bash.exe
endif
.SHELLFLAGS := -ec
.PHONY: help env db-up db-down db-logs db-psql db-reset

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
