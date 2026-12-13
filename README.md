# Red Santiago Data

[![CI](https://github.com/cristobalbn/red-santiago-data/actions/workflows/ci.yml/badge.svg)](https://github.com/cristobalbn/red-santiago-data/actions/workflows/ci.yml)

Plataforma de datos sobre la red de buses de Santiago, construida en AWS, con una aplicación web para explorarla y administrarla. Proyecto de portafolio y aprendizaje.

> **Estado (2026-12-08):** funciona de punta a punta en AWS y está apagada: la web se levanta solo durante las sesiones de trabajo (no hay demo pública permanente) y la carga diaria está desactivada.

## Qué hace

- **Ingesta respetuosa:** recorre los recorridos que publica red.cl (418) a 1 request cada 3 s, sin paralelismo. Solo guarda lo que cambió.
- **Cuarentena antes de publicar:** lo anómalo queda retenido hasta que alguien lo aprueba o lo rechaza; un barrido sospechoso se retiene entero.
- **Data lake medallion en S3:** Bronze (JSON original por versión), Silver (Parquet normalizado, con Glue/PySpark) y Gold (historial SCD2, con dbt y Athena).
- **Orquestación (Step Functions):** cierra el barrido, reconstruye Silver y Gold solo si algo cambió y publica una capa de servicio en S3 que la web lee.
- **Aplicación web (Next.js, tema oscuro):**
  - **Transporte:** mapa de intensidad de servicio, comparaciones, paraderos, recorridos, empresas y tiempos; fichas de cada recorrido y paradero.
  - **Datos y operación:** catálogo, explorador SQL, actividad de ingesta, pipelines (con cargas a pedido), revisión, fuentes, monitoreo y calidad.
  - **Administración:** usuarios, roles, áreas, auditoría y segundo factor.
- **Control:** pruebas de datos en cada build, hasta ocho alarmas por correo para la cadena diaria, la DLQ y errores de Lambda (incluida la web), y un presupuesto de USD 20 para todo el proyecto.

## Arquitectura

```text
Carga     EventBridge (04:00) o la app → planner → SQS FIFO → fetcher → S3 (en espera)
Cierre    Step Functions (04:30): finalizer (revisa) → Bronze → Glue → Silver
                                  → dbt + Athena → Gold → publisher → serving/
Web       CloudFront → Next.js en Lambda ← serving/ (S3)
                       RDS PostgreSQL (usuarios y auditoría) · Cognito · Athena
```

Más detalle en el [diseño técnico](documentation/architecture/mvp-design.md), el [registro de decisiones](documentation/decisions/README.md) y el [contrato de cuarentena y cargas](documentation/architecture/quarantine-contract.md).

## Stack

AWS (S3, Lambda, SQS, EventBridge, Step Functions, Glue, Athena, RDS, Cognito, CloudFront, ECR, CloudWatch, SNS, Budgets) · Python · PySpark · dbt Core · Next.js · TypeScript · Tailwind · shadcn/ui · Drizzle · PostgreSQL · MapLibre · ECharts · Terraform · Docker · GitHub Actions

## Estructura del repositorio

| Carpeta | Contenido |
|---|---|
| `ingestion/` | Lambdas de ingesta, cuarentena y operador (Python) |
| `processing/` | Job de Glue, publicación y proyecto dbt |
| `web/` | Aplicación Next.js ([README](web/README.md)) |
| `infrastructure/terraform/` | Infraestructura ([README](infrastructure/terraform/README.md)) |
| `scripts/` | Sesión web, imagen de dbt y empaquetado |
| `documentation/` | Diseño, decisiones, operación e investigación |

## Desarrollo local

Requisitos: Docker, GNU make, Node.js 26+, Python 3.13 + [uv](https://docs.astral.sh/uv/), Terraform y AWS CLI v2.

```bash
make env          # crea .env desde .env.example (completar los valores)
make web-install  # dependencias de la web
make db-migrate   # PostgreSQL local y migraciones
make web-dev      # http://localhost:3000
make help         # todas las tareas
```

Las pruebas usan datos guardados, nunca la API de red.cl: `make ingest-test processing-test web-check`.

## Operación en AWS

Requiere `aws login`. Región única: `us-east-2`.

| Tarea | Comando |
|---|---|
| Abrir una sesión web (10 a 20 min, dirección nueva) | `make dev-up` |
| Cerrarla: destruye la capa web y detiene la base, conservando los datos | `make dev-down` |
| Cerrar el barrido y reconstruir (`FORCE=1` aunque no haya cambios) | `make pipeline-run` |
| Publicar solo la capa de servicio | `make pipeline-publish` |
| Publicar la imagen de dbt y aplicar la orquestación | `make dbt-image` |

Para crear todo desde cero, ver [reconstrucción en AWS](documentation/operations/reconstruccion-aws.md).

## Integración continua y entrega

[CI](.github/workflows/ci.yml) corre en cada pull request hacia `main` y en cada push a `main`: ingesta y transformaciones con datos guardados, lint, tipos, pruebas, build y recorridos en navegador de la web, y formato y validez de Terraform. No usa credenciales de AWS.

Hay dos workflows manuales con OIDC ([sesión web](.github/workflows/dev-session.yml) e [imagen de dbt](.github/workflows/publish-dbt-image.yml)). **Hoy no están habilitados:** el entorno Terraform `github` [no se ha aplicado](infrastructure/terraform/README.md#habilitar-el-despliegue-desde-github).

## Costos

Estimado en cerca de USD 4,65 al mes con 48 horas de web e ingesta diaria, y USD 2,40 con todo parado (precios de lista de us-east-2 al 2026-12-07, [detalle](documentation/operations/reconstruccion-aws.md#6-costos-us-east-2-lista-oficial-publicada-al-2026-12-07-antes-de-créditos)). El presupuesto avisa al 50 % y 80 % del tope de USD 20, y si se proyecta superarlo.

## Datos

La fuente son APIs públicas de red.cl que no son de este proyecto. Los archivos de `ingestion/tests/fixtures/` son una muestra pequeña de esas respuestas, incluida solo para las pruebas. Este proyecto no está afiliado a Red Metropolitana de Movilidad ni al DTPM. No hay una licencia ni condiciones de uso confirmadas para reutilizarlos ([detalle](documentation/research/fuentes-candidatas.md)).

## Licencia

El código se distribuye bajo la licencia [MIT](LICENSE). La licencia no cubre los datos obtenidos de red.cl.
