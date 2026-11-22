# Diseño técnico del MVP — Red Santiago Data

> Estado: **validado** (RDS, hosting en Lambda, Step Functions en fase 4) · Fecha: 2026-11-21 · Región: **us-east-2**
> Leyenda: ✅ confirmado · 💡 recomendación (requiere validación) · ❓ pendiente de verificar

> **Actualización 2026-11-22 (decisiones 017 y 018).** Step Functions se adelantó: la cadena diaria ya no tiene pasos manuales y la web no tiene botón de sincronización.
>
> ```
> 04:00  EventBridge Scheduler ─► planner ─► SQS FIFO ─► fetcher ─► Bronze (S3)
> 04:30  EventBridge Scheduler ─► Step Functions "daily-pipeline"
>          CloseRun (finalizer) ── cada 5 min hasta que el barrido termine ──┐
>          ¿cambió algún recorrido? ─ sí ─► Glue bronze→silver (.sync) ─► dbt Gold (Lambda contenedor)
>          └────────────────────────── no ─────────────────────────────────┴─► Publish (publisher)
>
> Capa de servicio (S3, la lee la web con caché):
>   serving/runs.json            ejecuciones cerradas            (finalizer)
>   serving/network/*.json       red vigente: recorridos, paraderos, horarios, trazados (publisher)
>   ops/data_quality/*.json      resultados de los tests de dbt   (dbt)
> ```
>
> PostgreSQL (RDS) queda solo para datos transaccionales: usuarios, roles y auditoría. Lanzar a mano: `make pipeline-run` (`FORCE=1` reconstruye aunque no haya cambios) o `make pipeline-publish`.

## 0. Contexto y restricciones

| Tema | Valor |
|---|---|
| Objetivo | Portafolio en GitHub. La web solo está arriba durante sesiones de trabajo. |
| Cuenta AWS | ✅ Free plan, USD 100 en créditos, vence 2027-05-21. Es desechable. |
| Región | ✅ us-east-2. Es la *home region*: las demás regiones devuelven AccessDenied. |
| Presupuesto | ✅ Límite duro de USD 20 en total. Objetivo: menos de USD 5 al mes. |
| Fuentes | ✅ `red.cl` `getservicios/all` (418 recorridos) y `conocerecorrido?codsint=X` (~75 KB c/u) |
| Ingesta | ✅ Barrido diario a las 04:00 (America/Santiago), 1 llamada cada 3 s (~21 min). Solo se guarda lo que cambió. |
| Volumen | ~31 MB por barrido. En Bronze solo entran cambios, así que se esperan menos de 1 GB en total. |

## 1. Diagrama

```text
                    EventBridge Scheduler (04:00 CLT)
                                 │
                                 ▼
  red.cl ◄── Lambda "planner" ── lista 418 recorridos ──► SQS FIFO (1 MessageGroup)
                                                              │  DLQ FIFO
                                                              ▼
  red.cl ◄── Lambda "fetcher" (lotes de 10, sleep 3 s, backoff) ──┐
                                                                  │ hash ≠ ETag anterior
                                                                  ▼
                                      S3  bronze/  (JSON gzip, solo cambios)
                                                                  │
                                       Glue job Spark (2 DPU, Flex)
                                                                  ▼
                                      S3  silver/  (Parquet+Snappy, Glue Catalog)
                                                                  │
                                       dbt Core + Athena (SCD2, tests)
                                                                  ▼
                                      S3  gold/   (Parquet, Glue Catalog)
                                                                  │
          CloudFront ──► Lambda Function URL (Next.js en contenedor, ECR)
              (HTTPS)         │                │
                              │                └─► Athena (Data Explorer)
                              ▼  (VPC, subredes privadas, sin NAT)
                 RDS PostgreSQL db.t4g.micro (start/stop por sesión)

                 Cognito (login)         CloudWatch Logs (retención 14 días)
```

## 2. Servicios AWS del MVP

| Servicio | Uso | Estado |
|---|---|---|
| S3 | Data lake (bronze/silver/gold), resultados de Athena, estado de Terraform | ✅ |
| Lambda (Python) | planner y fetcher | ✅ |
| SQS FIFO + DLQ | Cola serializada: un solo `MessageGroupId` garantiza que nunca haya dos llamadas en paralelo **sin depender de reserved concurrency**, que las cuentas nuevas suelen no permitir. | 💡 |
| EventBridge Scheduler | Cron diario | ✅ |
| Glue (job Spark + Data Catalog) | Bronze → Silver | ✅ (dimensionado al mínimo) |
| Athena + dbt-athena | Silver → Gold, tests, Data Explorer | ✅ ❓ falta probar ejecución en Free plan |
| RDS PostgreSQL (db.t4g.micro, Single-AZ, 20 GB gp3, privado) | Base transaccional de la app | ✅ |
| VPC (subredes privadas, sin NAT) + endpoint gateway S3 + endpoints de interfaz efímeros | Conectividad privada web ↔ RDS | 💡 ver §7.1 |
| Lambda (contenedor) + CloudFront + ECR | Hosting de Next.js | 💡 cambio respecto de Fargate, ver §8 |
| Cognito (tier Lite/Essentials) | Autenticación | ✅ |
| CloudWatch | Logs, métricas, alarmas | ✅ |
| Budgets + Cost Anomaly Detection | Alertas de costo | ✅ |
| Parameter Store (estándar) | Configuración y secretos | ✅ (reemplaza a Secrets Manager) |

## 3. Fuera del MVP (y por qué)

| Componente | Motivo |
|---|---|
| Step Functions | Una cola FIFO más un cron alcanzan. Se incorpora cuando haya dependencias reales (ingesta → Glue → dbt). |
| ECS/Fargate | Necesita ALB o IP pública sin HTTPS. Lambda + CloudFront hace lo mismo con costo 0 en reposo. Opcional en una fase posterior como demo. |
| NAT, ALB, VPC endpoints de interfaz, KMS propia, Secrets Manager, RDS Proxy | Costo fijo por hora sin beneficio a este volumen. |
| API Gateway | La Function URL detrás de CloudFront cubre el caso. |
| Despliegue automático en cada push | El CI valida cada cambio. El despliegue web de dev se inicia y se detiene manualmente desde GitHub Actions, con OIDC desde `main`. |

## 4. Flujo de punta a punta

1. **04:00:** Scheduler invoca a *planner*.
2. *planner* llama a `getservicios/all`, encola 418 mensajes en el FIFO y registra el inicio en `pipeline_runs`.
3. *fetcher* procesa lotes de 10. Por cada recorrido:
   - GET con User-Agent identificable y timeout.
   - JSON canónico (claves ordenadas), luego MD5.
   - Compara con el hash guardado como metadata (`x-amz-meta-content-hash`) de `bronze/.../latest`, con un HEAD y sin descargar.
   - Si cambió, escribe la versión con fecha.
   - Espera 3 s.
   - Ante 429/5xx: backoff exponencial. Si hay N errores seguidos, se corta el barrido.
4. **Recorridos desaparecidos** (están en el estado anterior pero no en el listado): se registra un evento de "baja", sin descargar nada.
5. **Glue** (manual en el MVP, programado después): procesa los nuevos objetos de Bronze y los aplana en las tablas Silver.
6. **dbt** sobre Athena: construye las dimensiones SCD2 y los hechos Gold, y ejecuta los tests de calidad.
7. **Next.js:** lee metadatos desde RDS y datos analíticos desde Athena.

> La ingesta corre a las 04:00, cuando RDS está detenido. Por eso **los pipelines registran sus ejecuciones en S3** (`ops/pipeline_runs/*.json`) y no en RDS. La app los importa a `pipeline_runs` al iniciar la sesión, o los consulta vía Athena.

### Convenciones S3 (un bucket, prefijos por capa)
```text
s3://rsd-<account>-datalake/
  bronze/redcl/recorrido/codsint=101/fetched_date=2026-11-22/101_<hash>.json.gz
  bronze/redcl/recorrido/codsint=101/latest.json          (última versión; su metadata guarda el hash)
  bronze/redcl/servicios/fetched_date=2026-11-22/servicios.json.gz
  silver/<tabla>/snapshot_date=YYYY-MM-DD/*.parquet
  gold/<modelo>/...
  athena-results/   (lifecycle: borrar a los 7 días)
```

### Silver (borrador)
`operators`, `routes`, `route_directions` (ida/regreso), `stops` (deduplicados por `codSimt`), `route_stops` (orden y distancia), `route_shapes` (geometría), `schedules` (tipo de día, inicio, fin).

### Gold (borrador)
- **Dimensiones SCD2:** `dim_route` y `dim_stop`.
- **Hechos:** `fct_network_changes` (qué cambió, cuándo y en qué campo).
- **Agregados:** `agg_stops_by_comuna`, `agg_route_length`.

### Reglas de calidad iniciales
- `stopCoordenadaX` contiene la latitud: se normaliza y se valida con un test.
- Las coordenadas deben caer dentro del bbox de la RM.
- No debe haber paraderos duplicados.
- Horarios con formato `HH:MM` válido.
- Cada recorrido debe tener ida y regreso, o estar marcado explícitamente como circular.

## 5. Arquitectura interna de Next.js (monolito modular)

```text
web/src/
  app/                 rutas (App Router), layouts, route handlers (/api/*)
  features/<dominio>/  overview, pipelines, sources, catalog, quality, explorer, admin
     components/  server/ (casos de uso)  schemas/ (zod)
  server/
     db/          cliente Drizzle (node-postgres, pool chico) + esquema + migraciones
     repositories/
     integrations/  athena.ts, s3.ts, cognito.ts
     auth/          sesión, middleware, autorización por permisos
  components/ui/   componentes base (Tailwind)
  lib/             utilidades puras
```
- 💡 **ORM: Drizzle.** Tipado fuerte, migraciones SQL versionadas y bundle liviano para Lambda (Prisma suma un engine más pesado). Pool de máx. 2 conexiones por instancia de Lambda y concurrencia de la Lambda web acotada, para no agotar las conexiones de un t4g.micro.
- Autorización en el servidor (route handlers y server actions). El middleware solo redirige.

## 6. Modelo inicial de PostgreSQL (fase 1: lo mínimo)
`users`, `roles`, `user_roles`, `data_sources`, `pipelines`, `pipeline_runs`, `pipeline_tasks`, `data_quality_results`, `audit_logs`.
Para después: `permissions` (granular), `projects`, `notifications` y `datasets` (lo cubre el Glue Catalog).

## 7. Terraform

```text
infrastructure/terraform/
  bootstrap/            bucket de estado (lockfile nativo de S3, sin DynamoDB)
  modules/  data_lake/  ingestion/  processing/  web/  database/  auth/  observability/
  environments/dev/     main.tf, variables, tags por defecto
```
- `default_tags`: `Project=red-santiago-data`, `Environment=dev`, `ManagedBy=terraform`.
- Dos capas: **persistente** (S3, Catalog, ECR, Cognito, VPC, RDS) y **efímera** (CloudFront, Lambda web, endpoints de interfaz), que se destruye al cerrar la sesión.

### 7.1 Red (💡 recomendación)
- VPC propia con 2 subredes privadas (RDS exige un subnet group de 2 AZ). **Sin NAT y sin IPv4 pública.**
- RDS `publicly_accessible = false`. El security group solo acepta conexiones desde el SG de la Lambda web.
- La Lambda web corre dentro de la VPC. Para llegar a AWS sin NAT:
  - S3: endpoint **gateway**, gratis y permanente.
  - Athena, Cognito y SSM: endpoints de **interfaz** (USD 0,01/h por AZ cada uno, verificado en us-east-2) en **una sola AZ** y **solo en la capa efímera**. Se crean con `web-up` y se destruyen con `web-down`.
  - La validación de tokens de Cognito usa el JWKS, que se descarga al desplegar y se inyecta como configuración, así que no hace falta salir a internet.
- Descartado: RDS público con SG abierto. Es más simple, pero expone el puerto 5432 a internet y suma IPv4 pagada. Es poco defendible en un portafolio.

## 8. Cambios respecto del prompt maestro (requieren validación)

| Antes | Propuesta | Por qué |
|---|---|---|
| us-east-1 | **us-east-2** | Lo impone la cuenta |
| Next.js en ECS Fargate | **Next.js en contenedor → ECR → Lambda (Lambda Web Adapter) → CloudFront** | HTTPS gratis, costo 0 en reposo, sin ALB. Se mantienen Docker y ECR en el portafolio. |
| 5–50 GB/mes | menos de 1 GB en total | Volumen real medido |
| Step Functions desde el inicio | Fase 4 | Aún no hay dependencias que orquestar |

## 9. Ejecución y apagado
- **Siempre encendido** (costo ~0): ingesta serverless, S3, Catalog, Cognito, ECR.
- **RDS:** `make dev-up` lo inicia y espera a que esté `available`; `make dev-down` lo detiene.
  - **Red de seguridad:** una Lambda programada (EventBridge Scheduler, cada noche) lo detiene si quedó encendido. También cubre el reinicio automático que hace AWS a los 7 días.
  - Backups: retención de 1 día; el snapshot final se toma solo al destruir.
- **Web:** `make web-down` destruye CloudFront y la Function URL. `make web-up` las recrea, en unos 5 min.
- **Glue:** solo jobs, nunca sesiones interactivas. `Timeout=10 min`, `MaxRetries=0`, 2 DPU, Flex.

## 10. Costos estimados (us-east-2, lista de precios oficial al 2026-11-21, antes de créditos)

| Servicio | Supuesto | USD/mes |
|---|---|---|
| Lambda ingesta | ~13k invocaciones, ~5k GB-s | 0 (gratis siempre) |
| SQS / Scheduler | ~13k mensajes / 30 invocaciones | 0 |
| S3 | menos de 1 GB + requests | ~0,05 |
| Glue | 30 jobs × 2 DPU × ~2 min × USD 0,29 | ~0,60 |
| Athena | USD 5/TB, consultas de pocos MB | ~0,10 |
| RDS db.t4g.micro | 48 h × USD 0,016 | ~0,77 |
| RDS storage | 20 GB gp3 × USD 0,115 (se cobra aunque esté detenido) | 2,30 |
| VPC endpoints de interfaz | 3 × 48 h × USD 0,01 (solo en sesión, 1 AZ) | ~1,44 |
| Lambda web + CloudFront | uso esporádico | ~0 |
| ECR | ~0,5 GB × USD 0,10 | ~0,05 |
| CloudWatch Logs | menos de 5 GB | 0 |
| **Total** | | **~USD 5,50/mes** |

Con USD 100 de créditos y el Free plan, el riesgo de cobro real es nulo hasta mayo de 2027.

## 11. Riesgos

| Riesgo | Mitigación |
|---|---|
| ❓ El Free plan bloquea la creación o ejecución de Athena, Glue o RDS | Prueba de humo de centavos antes de escribir Terraform |
| red.cl cambia el formato o bloquea | Contratos con validación de esquema; los JSON crudos quedan en Bronze; backoff y corte automático |
| RDS u endpoints olvidados encendidos | Lambda nocturna de apagado; `dev-down` verifica que no quede nada; alarma si RDS lleva más de 6 h `available` |
| Lambda web agota las conexiones de RDS | Pool de 2 + concurrencia reservada baja (o tope de la Function URL) |
| Una sesión de Glue o un job olvidado | Solo jobs con timeout; Budgets a USD 1/5/10 |
| Cold start de Next.js en Lambda | Aceptable para una demo; se puede precalentar al inicio de la sesión |
| Credenciales en el repo | Parameter Store, `.gitignore`, `aws login` temporal |

## 12. Orden de implementación (incremental)

1. **Bases:** estructura del repo, README, `.gitignore`, convenciones, Docker Compose (Postgres local), Makefile.
2. **Prueba de humo AWS:** Athena, Glue, RDS y Lambda en el Free plan (centavos). Budgets.
3. **Terraform bootstrap:** bucket de estado y el bucket del data lake.
4. **Ingesta local:** cliente red.cl en Python con fixtures guardados y tests.
5. **Ingesta en AWS:** planner, FIFO, fetcher y Bronze.
6. **Silver:** job PySpark (desarrollado en local) y Glue Catalog.
7. **Gold:** dbt-athena, SCD2 y tests.
8. **Web, bases:** Next.js, Tailwind, Drizzle con Postgres local, layout y Overview.
9. **Web:** Cognito, Pipelines, Catalog, Quality, Explorer.
10. **Deploy web y CI/CD.**
