# Diseño técnico — Red Santiago Data

> Estado vigente al **2026-12-08**, contrastado con el código y Terraform. Región: **us-east-2**.
> El porqué de cada elección está en el [registro de decisiones](../decisions/README.md). La propuesta inicial del MVP (2026-11-21) queda en el historial de git.

## 1. Contexto y restricciones

| Tema | Valor |
|---|---|
| Objetivo | Portafolio y aprendizaje. La web solo está arriba durante sesiones de trabajo. |
| Cuenta AWS | Free plan con créditos. Es desechable: el entregable es el repositorio. |
| Presupuesto | Límite duro de USD 20 en total. |
| Fuente | `red.cl`: `getservicios/all` (lista, 418 recorridos) y `conocerecorrido?codsint=X` (uno por recorrido). |
| Cortesía con la fuente | 1 request cada 3 s, sin paralelismo, User-Agent identificable, backoff ante 429/5xx y corte tras 5 fallos seguidos. |
| Volumen | Data lake de decenas de MB (medido el 2026-12-08: Bronze 8 MB, Silver 4 MB, Gold 1 MB, sin contar resultados de Athena). |

## 2. Flujo de datos

```text
EventBridge Scheduler (04:00 America/Santiago) ─┐
App → Lambda operador ──────────────────────────┴─► planner ─► SQS FIFO (+ DLQ) ─► fetcher
                                                                                    │ solo si cambió
                                                                                    ▼
                                                                  ops/quarantine/candidates/
Step Functions "daily-pipeline" (04:30, o al terminar una carga/decisión)
  CloseRun (finalizer): espera el fin del barrido y revisa los candidatos
       ├─ limpio ──► bronze/            └─ anómalo ──► caso retenido (serving/quarantine*)
  ¿hay algo nuevo en Bronze, o force? ── sí ─► Glue bronze→silver ─► dbt Gold (Lambda) ─┐
                                      └─ no ───────────────────────────────────────────┴─► publisher ─► serving/
```

- El **fetcher** compara la huella del contenido con lo publicado; si no cambió, no guarda nada.
- El **finalizer** publica lo limpio y retiene lo anómalo ([contrato](quarantine-contract.md)). Si cambia más del 30 % de los recorridos o desaparece más del 5 % de la lista, retiene el barrido entero.
- Silver y Gold se reconstruyen solo si Bronze tiene algo que aún no se ha construido.
- Si falla Silver o Gold, se publica lo que haya quedado construido, la ejecución termina fallida y se dispara la alarma.
- Las Lambdas registran las ejecuciones en S3, no en PostgreSQL, porque la base está apagada fuera de las sesiones.

Los dos horarios están **desactivados** (`ingestion_schedule_enabled = false`) mientras no se quiera ingesta diaria.

## 3. Data lake

Un solo bucket `rsd-dev-datalake-<cuenta>`: cifrado (SSE-S3), sin acceso público, solo TLS y sin versionado de S3 (Bronze ya guarda cada versión como objeto propio).

| Prefijo | Contenido |
|---|---|
| `ops/quarantine/` | Candidatos y estado de la revisión |
| `bronze/redcl/` | JSON original comprimido, por recorrido y versión, y la lista de servicios |
| `silver/` | Parquet: operadores, recorridos, sentidos, paraderos, paraderos por recorrido, trazados y horarios. Toma la última versión de cada día |
| `gold/` | `dim_route` y `dim_stop` (SCD2), `fct_network_changes` y `agg_stops_by_comuna` |
| `serving/` | Lo que lee la web: `runs.json`, `network/`, `quarantine.json`, `loads.json` |
| `ops/pipeline_runs/`, `ops/data_quality/` | Registro de ejecuciones y resultados de las pruebas de dbt |
| `athena-results/` | Resultados de consultas; se borran a los 7 días |

Las reglas de calidad se aplican en dos momentos: antes de publicar (esquema y valores, en `ingestion/src/rsd_ingestion/gate/`) y después de construir (pruebas de dbt).

## 4. Cómputo

| Pieza | Configuración |
|---|---|
| Lambdas de ingesta | `planner`, `fetcher` (lotes de 5), `finalizer`; un mensaje va a la DLQ tras 3 intentos |
| Lambda `operador` | Única vía de la web para pedir cargas y decidir retenciones, de una en una |
| Glue | Un job Spark, 2 × G.1X, Flex, timeout de 10 min |
| dbt | Lambda con imagen de contenedor (decisiones 018 a 020) |
| Athena | Workgroup con tope de 1 GB por consulta |
| Step Functions | Estándar, timeout de 4 h |

## 5. Aplicación web

Next.js (App Router) en una Lambda con imagen de contenedor, detrás de CloudFront. La Function URL solo atiende peticiones con la cabecera secreta que añade CloudFront. Los archivos de `/_next/static` los sirve CloudFront desde S3 (038).

```text
web/src/
  app/(platform)/      páginas (network, routes, stops, catalog, explorer, overview,
                       pipelines, quarantine, sources, monitoring, quality, admin)
  app/api/             auth, health y datos de red (incluida la exportación CSV)
  features/<dominio>/  componentes, casos de uso y esquemas
  server/              auth, db (Drizzle), integraciones AWS, auditoría, arranque
  config/              navegación y tabla de acceso (access.ts)
  proxy.ts             sesión, permisos y cabeceras antes de responder
```

- **Datos analíticos:** de `serving/` en S3, con caché en memoria y revalidación por ETag. El Explorador y el Catálogo usan Athena y Glue Data Catalog.
- **PostgreSQL:** solo lo transaccional (`users`, `roles`, `user_roles`, `invitations`, `audit_logs`). Las migraciones corren al arrancar la Lambda.
- **Acceso:** Cognito (inicio de sesión administrado, TOTP opcional), cookie de sesión cifrada y revocable, permisos por página, acción y exportación comprobados en el servidor (decisiones 022 a 028 y 031).
- **Interfaz:** tema oscuro único, shadcn/ui, ECharts y MapLibre con teselas de OpenFreeMap.

## 6. Infraestructura

Todo con Terraform (`infrastructure/terraform`), con las etiquetas `Project`, `Environment` y `ManagedBy`.

- **Capa persistente:** S3, Glue, Lambdas de datos, colas, Step Functions, ECR, Cognito, VPC, RDS, alarmas y presupuesto.
- **Capa de sesión** (`make dev-up` / `make dev-down`): instancia NAT, Lambda web, Function URL y CloudFront. Al iniciarla se publican en S3 los archivos estáticos de la imagen desplegada.

**Red:** VPC propia. RDS en subredes privadas, sin acceso público. La Lambda web sale a internet por una instancia NAT `t4g.micro` que solo existe durante la sesión, y llega a S3 por un endpoint gateway sin costo. No hay NAT Gateway, balanceador ni endpoints de interfaz (decisión 033).

**Base:** RDS PostgreSQL `db.t4g.micro`, 20 GB, respaldos de 1 día, protección contra borrado. Una tarea programada la detiene a las 02:00, lo que cubre también el reinicio automático de AWS a los 7 días.

## 7. Observabilidad y costos

- Logs en CloudWatch (14 días).
- Hasta ocho alarmas por correo (SNS): ejecución de la cadena fallida, mensajes en la DLQ y errores de las Lambdas `planner`, `finalizer`, `publisher`, `dbt-gold`, `operator` y `web`.
- Las alarmas de Lambda suman los errores en períodos de una hora y se activan con un error. La alarma web permanece creada y trata la falta de datos como normal cuando la Lambda está apagada. Las alarmas de `dbt-gold` y `operator` se crean al habilitar la cadena.
- Presupuesto de USD 20 con avisos al 50 % y 80 % reales y al 100 % proyectado. Mide toda la cuenta.
- Estimación de costos: [reconstrucción en AWS, §6](../operations/reconstruccion-aws.md).

## 8. Riesgos y límites

| Riesgo | Situación |
|---|---|
| red.cl cambia el formato o bloquea | La revisión retiene lo distinto; el original queda en Bronze; backoff y corte |
| Uso de los datos | Sin licencia ni condiciones confirmadas |
| Pérdida del data lake | Sin versionado ni copia fuera de la cuenta; red.cl solo entrega la red vigente |
| Instancia NAT olvidada | Sigue cobrando hasta `make dev-down`; el apagado nocturno solo cubre la base |
| Abuso de la web | Sin WAF ni límite de peticiones |
| Disponibilidad | Sin redundancia; no es un servicio de producción |

