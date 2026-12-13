# Reconstrucción en AWS desde cero

**Hoy (2026-12-08) no hace falta reconstruir:** la infraestructura existe y está apagada. Basta `make dev-up` y, al terminar, `make dev-down`.

Esta guía sirve si se destruye o se cambia de cuenta. Se ejecutó el 2026-12-08 sobre una cuenta sin recursos del proyecto. Observado: Docker Desktop debe estar abierto antes de `make dbt-image`; el proveedor OIDC de GitHub ya existe en la cuenta. Operar solo sobre recursos de este proyecto; no importar, modificar ni borrar nada más. Destruir el data lake es irreversible: red.cl solo entrega la red vigente.

## 0. Antes de crear nada
1. **Gasto (usuario):** en Billing / Cost Explorer, revisar cuánto del tope de USD 20 ya está usado y que queden créditos. Fijar fecha de destrucción según §6.
2. **Dónde:** el checkout principal, en `main`, con Git Bash. Tiene `terraform.tfvars` (en un worktree hay que crearlo desde el `.example`).
3. **Herramientas:** AWS CLI v2, Terraform 1.17.2, Docker encendido, `uv`, `make`, `python` y `docker-credential-ecr-login` en `~/.local/bin`.
4. **`terraform.tfvars` (usuario):** `admin_email` real y, para el primer despliegue, `ingestion_schedule_enabled = false` (por defecto es `true` y el barrido de las 04:00 queda activo).
5. **Respaldos:** buscar antes de dar algo por perdido.
```bash
find data -type f | head                      # lake local; el 2026-12-07: 0 archivos
find . -name '*.tfstate*' -not -path '*/node_modules/*'                    # estado local
find . ~/Downloads \( -name '*.dump' -o -name '*.parquet' -o -name '*.json.gz' \) -not -path '*/node_modules/*'
docker volume ls | grep pgdata                # base de DESARROLLO, no es copia de RDS
```
   Sin otro respaldo (revisar también la papelera de OneDrive), el historial Bronze/SCD2, los usuarios y la auditoría empiezan de cero. Un barrido nuevo solo recupera la red vigente.
6. **Sesión (usuario) y colisiones:**
```bash
aws login && export AWS_REGION=us-east-2 AWS_PAGER=""
aws sts get-caller-identity --query Account --output text     # esperado: <account-id>
aws iam list-open-id-connect-providers                        # ¿ya existe token.actions.githubusercontent.com?
aws logs describe-log-groups --log-group-name-prefix /aws-glue/jobs --query 'logGroups[].logGroupName'
aws budgets describe-budgets --account-id <account-id> --query "Budgets[?starts_with(BudgetName,'rsd-')].BudgetName"
aws iam list-roles --query "Roles[?starts_with(RoleName,'rsd-')].RoleName"
```
   Los `backend.hcl` no están en git: crearlos desde `backend.hcl.example` con el ID de la cuenta.

## 1. Qué puede fallar
| Paso | Problema | Qué hacer |
|---|---|---|
| `terraform init` | Si se borró el bucket de estado, los `.terraform/` locales aún recuerdan ese backend | Usar `-reconfigure` (§2) |
| `make tf-init` / `apply` antes del bootstrap | El bucket de estado no existe | Bootstrap primero |
| `apply` de dev | Falla si ya existen los log groups `/aws-glue/jobs/{output,error,logs-v2}` (nombres no propios del proyecto) | Detenerse y decidir; importarlos implica que `destroy` los borre |
| `apply` de `github` | Falla si ya existe el proveedor OIDC de GitHub | No importarlo; cambiar el código para leerlo como `data` |
| Workflows de GitHub | Fallan hasta aplicar dev y `github` | Ejecutarlos al final |

## 2. Orden de comandos
```bash
TF_BOOT=infrastructure/terraform/bootstrap
TF_DEV=infrastructure/terraform/environments/dev
# 1) Bootstrap del estado: primero local, luego se migra al bucket
printf 'terraform {\n  backend "local" {}\n}\n' > $TF_BOOT/backend_override.tf
terraform -chdir=$TF_BOOT init -reconfigure
terraform -chdir=$TF_BOOT apply
rm $TF_BOOT/backend_override.tf
terraform -chdir=$TF_BOOT init -migrate-state -backend-config=backend.hcl
# 2) Entorno dev (crea RDS y Cognito; envía los correos)
terraform -chdir=$TF_DEV init -reconfigure -backend-config=backend.hcl
make tf-plan      # revisar: sin NAT instance, Lambda web ni CloudFront
make tf-apply
# 3) Imagen dbt, Lambda dbt, Step Functions y su alarma (ver §1 si falla)
make dbt-image
# 4) Web: imagen, capa de sesión y migraciones
make dev-up
```
**Usuario, tras `tf-apply`:** confirmar el correo de suscripción SNS (sin eso no llegan alarmas; los avisos de Budgets no piden confirmación) y guardar la contraseña temporal de Cognito, que vence en 7 días. Si venció: `aws cognito-idp admin-create-user --user-pool-id <id> --username <correo> --message-action RESEND`.

**Imágenes:** `dbt-image` publica `rsd-dev-dbt` y guarda la etiqueta en SSM; `dev-up` publica `rsd-dev-web`. **Migraciones:** RDS es privado; las migraciones Drizzle corren solas al arrancar la Lambda web (`RUN_MIGRATIONS=true`). `make db-migrate` es solo para la base local.

**Primera carga** (llama a red.cl, ~22 min, 1 request cada 3 s; no repetirla sin motivo). Con el lake vacío no hay versión anterior contra la cual comparar: un recorrido que ya venga con valores defectuosos queda retenido en Revisión. La carga inicial a través de la cuarentena no se ha probado (la del 2026-12-08 fue anterior).
```bash
aws lambda invoke --function-name rsd-dev-redcl-planner out.json && cat out.json && rm out.json
# esperar a que la cola quede vacía
make pipeline-run
```
**GitHub** (opcional): seguir «Habilitar el despliegue desde GitHub» en [el README de Terraform](../../infrastructure/terraform/README.md), usando `init -reconfigure`. Va después de dev porque lee su VPC y su user pool.

Al validar, activar los horarios (`ingestion_schedule_enabled = true`, `make tf-apply`) solo si se quiere ingesta diaria.

## 3. Verificaciones
- [ ] `make tf-plan` sin cambios pendientes (con la web arriba, `session.auto.tfvars` mantiene la capa).
- [ ] La ejecución de Step Functions termina en `Succeeded`; la DLQ está vacía.
- [ ] Existen `serving/runs.json`, `serving/network/*.json` y `ops/data_quality/`.
- [ ] `curl <app_url>/api/health` responde 200 y el log `/aws/lambda/rsd-dev-web` dice `Database migrations are up to date`.
- [ ] Login con el admin: pide cambiar la contraseña y ve Administración.
- [ ] Alarmas creadas (3) y presupuesto `rsd-dev-project-total`. El presupuesto mide **toda la cuenta**, sin filtro por proyecto.

**IAM, decisión 023** (nunca validada contra AWS):
- [ ] Catálogo lista solo Silver y Gold, y abre sus tablas.
- [ ] Explorador consulta Silver, Gold e `information_schema`; una consulta a `rsd_dev_silver_stg` es denegada o no la ve.
- [ ] `make pipeline-run FORCE=1` completa `BuildGold`: prueba el rol de la Lambda dbt (`make gold-build` usa tus credenciales y no sirve). Si hay `AccessDenied` sobre `database/default`, ese rol no lo incluye.
- [ ] Monitoreo muestra la profundidad de la cola de recorridos y de la DLQ.

## 4. Apagado (cada sesión)
`make dev-down` destruye la NAT instance, la Lambda web y CloudFront, y detiene RDS. Confirmar `EC2 instances running: 0` y RDS `stopped`. Ojo: aplica todo cambio pendiente de dev sin preguntar. Si se omite, RDS se detiene a las 02:00, pero **la NAT instance sigue cobrando**. Para pausar la ingesta: `ingestion_schedule_enabled = false` y `make tf-apply`.

## 5. Destrucción (irreversible)
1. Respaldar: `aws s3 sync s3://rsd-dev-datalake-<account-id> data/backup/` (ignorado por git).
2. `make dev-down`; luego, si se aplicó: `terraform -chdir=infrastructure/terraform/environments/github destroy` (antes que dev).
3. Quitar protecciones: iniciar RDS y esperar `available` (sin eso no hay snapshot final); `aws rds modify-db-instance --db-instance-identifier rsd-dev-db --no-deletion-protection --apply-immediately`; `aws cognito-idp update-user-pool --user-pool-id <id> --deletion-protection INACTIVE`.
4. Vaciar el lake (`force_destroy = false`): `aws s3 rm s3://rsd-dev-datalake-<account-id> --recursive`.
5. `make ingest-build && terraform -chdir=$TF_DEV destroy`.
6. Borrar lo que queda fuera: snapshot `rsd-dev-db-final` (cobra almacenamiento y su nombre bloquea otra destrucción) y la base Glue `rsd_dev_silver_stg`, creada por dbt.
7. Opcional: vaciar (todas las versiones) y borrar el bucket de estado desde la consola; Terraform lo impide con `prevent_destroy`.
8. Comprobar: `aws resourcegroupstaggingapi get-resources --tag-filters Key=Project,Values=red-santiago-data`, más snapshots RDS y distribuciones CloudFront.

## 6. Costos (us-east-2, lista oficial publicada al 2026-12-07, antes de créditos)
**Con costo fijo por hora:** RDS (mientras está encendido), NAT instance `t4g.micro` y su IPv4 pública (solo en sesión). El **almacenamiento RDS se cobra siempre**, aun detenido. No hay NAT Gateway, ALB ni endpoints de interfaz (el §7.1 y §10 del diseño están desactualizados en esto).

| Concepto (supuesto mensual) | Precio y fuente | USD/mes |
|---|---|---|
| RDS 20 GB gp3 | 0,115/GB-mes [RDS] | 2,30 |
| RDS db.t4g.micro, 48 h | 0,016/h [RDS] | 0,77 |
| NAT t4g.micro, 48 h (+ disco ~8 GB) | 0,0084/h [EC2]; gp3 0,08/GB-mes | 0,45 |
| IPv4 pública, 48 h | 0,005/h [VPC] | 0,24 |
| Glue Flex, 30 × 2 DPU × 2 min | 0,29/DPU-h [Glue] | 0,58 |
| Athena (~1.100 consultas, mínimo 10 MB) | 5/TB [Athena] | ~0,10 |
| S3 (< 1 GB y requests) | 0,023/GB-mes; PUT 0,005/1.000 [S3] | ~0,10 |
| ECR (< 1 GB) | 0,10/GB-mes [ECR] | ~0,10 |
| Lambda (~13.000 GB-s) | 0,0000133–0,0000167/GB-s [Lambda] | 0–0,25 |
| 5 métricas de alarma | 0,10 c/u [CloudWatch] | 0–0,50 |
| Step Functions (< 4.000 transiciones) | 0 hasta 4.000; luego 0,000025 [SFN] | 0 |
| **Total con 48 h de web e ingesta diaria** | | **~4,65 (hasta ~5,40 sin capas gratuitas)** |

Sin sesiones web: ~3,20. Sin sesiones ni ingesta: ~2,40. SQS, Scheduler, Cognito, CloudFront, SNS, SSM y logs se estiman en ~0 a este volumen (supuesto, no cotizado).

- **Reconstruir** (un día, 4 h de web, 2–3 jobs Glue): **~USD 0,30**; reservar USD 1 por reintentos.
- **Contra el tope total de USD 20:** meses posibles = (20 − ya gastado) / costo mensual. Dejarlo hasta el 2027-05-21 (~5,5 meses) cuesta **~26–30 con sesiones: supera el tope**; sin sesiones, ~17,50 más lo ya gastado. Recomendación: reconstruir, validar, demostrar y destruir.
- NAT + IPv4 olvidados todo un mes: ~10,40 extra. Un snapshot final conservado: hasta 1,90/mes (0,095/GB-mes [RDS]).

Fuentes (AWS Price List; `<S>` en `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<S>/current/us-east-2/index.csv`): [RDS] `AmazonRDS`, [EC2] `AmazonEC2`, [VPC] `AmazonVPC`, [Glue] `AWSGlue`, [Athena] `AmazonAthena`, [S3] `AmazonS3`, [ECR] `AmazonECR`, [Lambda] `AWSLambda`, [CloudWatch] `AmazonCloudWatch`, [SFN] `AmazonStates`.

## 7. Recuperación

Para un daño parcial, sin destruir el resto. Revisado contra Terraform el 2026-12-13; **las restauraciones no se han ensayado**. No dar por recuperable lo que no tenga una copia comprobada.

| Qué | Copia que existe | Si se pierde |
|---|---|---|
| Estado de Terraform | Versiones del bucket `rsd-tfstate-<account-id>` (las 10 más recientes y las de menos de 30 días) | Restaurar una versión |
| Base de la app (usuarios, roles, auditoría, revisión) | Copias automáticas de RDS durante **1 día**; snapshot `rsd-dev-db-final` solo al destruir con Terraform | Pasado ese día, no se recupera |
| Bronze | Ninguna (el lake no tiene versionado) | Solo vuelve la red vigente con un barrido nuevo; el historial se pierde |
| Silver, Gold y `serving/` | Se derivan de Bronze | `make pipeline-run FORCE=1` |
| `ops/` (ejecuciones y calidad) | Ninguna | El historial no se recupera; las ejecuciones nuevas crean registros |
| Imágenes dbt y web | ECR guarda las 3 últimas; la fuente está en git | `make dbt-image` y `make dev-up` desde el commit deseado |
| Parámetros de SSM | Los genera Terraform | `make tf-apply`; un secreto de sesión nuevo cierra las sesiones |
| Cuentas de Cognito | Ninguna; contraseñas y TOTP no se exportan | Invitar de nuevo y reasignar roles |

**Antes de un cambio arriesgado** (ambas copias quedan fuera de git):
```bash
aws s3 sync s3://rsd-dev-datalake-<account-id> data/backup/
aws rds create-db-snapshot --db-instance-identifier rsd-dev-db --db-snapshot-identifier rsd-dev-db-manual-<fecha>   # se cobra hasta borrarlo
```

**Estado de Terraform:** sin ningún `apply` en curso, listar las versiones y copiar la elegida sobre la actual. Después, `make tf-plan` y revisar antes de aplicar.
```bash
aws s3api list-object-versions --bucket rsd-tfstate-<account-id>
aws s3api copy-object --bucket rsd-tfstate-<account-id> --key <clave> --copy-source "rsd-tfstate-<account-id>/<clave>?versionId=<versión>"
```

**Base de datos:** RDS restaura siempre en una instancia nueva.
1. Con la web apagada, restaurar con otro nombre (`aws rds restore-db-instance-to-point-in-time` o `restore-db-instance-from-db-snapshot`), indicando el mismo grupo de subredes, grupo de seguridad y grupo de parámetros.
2. Cuando esté disponible, renombrar la dañada (`modify-db-instance --new-db-instance-identifier`) y dar a la restaurada el nombre `rsd-dev-db`.
3. Terraform sigue apuntando a la instancia anterior: `terraform state rm module.database.aws_db_instance.this` y `terraform import module.database.aws_db_instance.this rsd-dev-db`.
4. `make tf-plan`: debe ajustar la contraseña y la protección contra borrado sin reemplazar la instancia. Si propone reemplazarla, detenerse.
5. Comprobada la app, borrar la instancia dañada (cobra mientras exista).
