# Terraform

| Carpeta | Qué contiene | Estado |
|---|---|---|
| `bootstrap/` | Bucket del estado de Terraform (`rsd-tfstate-<cuenta>`): versionado, cifrado, privado y solo con TLS | Se aplica una vez; su propio estado vive en el mismo bucket |
| `environments/dev/` | Entorno de desarrollo. Compone los módulos | `dev/terraform.tfstate` |
| `environments/github/` | Proveedor OIDC y roles de GitHub Actions para la sesión web y la imagen de dbt | `github/terraform.tfstate` |
| `modules/data_lake/` | Bucket del data lake: cifrado, privado, solo TLS; los resultados de Athena se borran a los 7 días | — |
| `modules/ingestion/` | `planner`, `fetcher`, `finalizer`, cola FIFO con DLQ y horario de la carga | — |
| `modules/processing/` | Job de Glue, bases del catálogo y workgroup de Athena | — |
| `modules/orchestration/` | Step Functions, dbt, publisher, operador y horario del cierre | — |
| `modules/network/` | VPC, subredes y endpoint gateway de S3 | — |
| `modules/database/` | RDS PostgreSQL y apagado nocturno | — |
| `modules/auth/` | Cognito: user pool, cliente y pantalla de ingreso | — |
| `modules/web/` | Capa de sesión (instancia NAT, Lambda web, CloudFront) y repositorio de la imagen | — |
| `modules/monitoring/` | Alarmas, SNS y presupuesto | — |

El lock del estado usa el lockfile nativo de S3 (`use_lockfile`), sin DynamoDB.

## Uso diario
```bash
aws login                     # credenciales temporales
make tf-plan                  # revisar cambios en dev
make tf-apply                 # aplicar
make dev-up / make dev-down   # abrir y cerrar la capa web
```

`terraform.tfvars` (ignorado; ver el `.example`) define `admin_email` e `ingestion_schedule_enabled`. `session.auto.tfvars` lo escriben `dev-up` y `dev-down`: mientras exista con la web activa, un `apply` la conserva.

## Habilitar el despliegue desde GitHub

**Sin aplicar al 2026-12-08:** dar a GitHub acceso a la cuenta está por decidir. Si el proveedor OIDC de GitHub ya existe en la cuenta (ocurre en la actual), el `apply` fallará hasta leerlo como `data`.

Con dev ya provisionado, inicia sesión local con `aws login`. Aplica la configuración de identidad y registra el ARN como variable de Actions del repositorio.

```bash
terraform -chdir=infrastructure/terraform/environments/github init -backend-config=../dev/backend.hcl
terraform -chdir=infrastructure/terraform/environments/github apply
gh variable set DEV_WEB_DEPLOY_ROLE_ARN --repo cristobalbn/red-santiago-data \
  --body "$(terraform -chdir=infrastructure/terraform/environments/github output -raw deploy_role_arn)"
gh variable set DEV_DBT_IMAGE_ROLE_ARN --repo cristobalbn/red-santiago-data \
  --body "$(terraform -chdir=infrastructure/terraform/environments/github output -raw dbt_image_role_arn)"
```

La política de confianza fija el sujeto OIDC inmutable del repositorio y de `main`, junto con el nombre del workflow. El rol tiene acceso al estado de dev y los permisos para operar la web por sesión. El workflow revisa el plan antes de aplicarlo y exige que los cambios se limiten a la capa de sesión y al cliente de Cognito. Aplica los cambios de recursos persistentes de dev desde el equipo local.

IAM y STS tienen un costo adicional de USD 0. Los recursos web y RDS se facturan durante la sesión según el uso. [Precios de IAM y STS](https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html#iam-introduction-cost).

El rol de **Publish dbt image** publica en `rsd-dev-dbt` y consulta el parámetro que identifica la imagen activa para protegerla de la política de retención de tres imágenes. `make dbt-image` activa las imágenes desde el equipo local. El almacenamiento privado de ECR en `us-east-2` cuesta USD 0,10 por GB al mes antes de créditos. [Precios de Amazon ECR](https://aws.amazon.com/ecr/pricing/).

## Recrear el bootstrap desde cero (cuenta nueva)
1. En `bootstrap/`, crea un `backend_override.tf` (está en `.gitignore`) con:
   ```hcl
   terraform {
     backend "local" {}
   }
   ```
2. Ejecuta `terraform init` y luego `terraform apply`.
3. Borra el override y migra el estado al bucket recién creado: `terraform init -migrate-state -backend-config=backend.hcl`.
4. Actualiza `backend.hcl` en `bootstrap/` y en `environments/dev/` con el nombre del nuevo bucket.
