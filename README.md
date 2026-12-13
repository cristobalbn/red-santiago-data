# Red Santiago Data

[![CI](https://github.com/cristobalbn/red-santiago-data/actions/workflows/ci.yml/badge.svg)](https://github.com/cristobalbn/red-santiago-data/actions/workflows/ci.yml)

Plataforma de datos sobre la red de buses de Santiago, hecha de punta a punta: ingiere las APIs públicas de red.cl (418 recorridos) sin sobrecargarlas, retiene lo anómalo antes de publicarlo, construye un data lake medallion en AWS y lo muestra en una aplicación web con mapas, historial de cambios, operación del pipeline, permisos por página y un asistente de solo lectura. Todo bajo un tope de **USD 20** para el proyecto completo. Es un proyecto de portafolio y aprendizaje.

> **Estado:** funciona en AWS, sin demo pública permanente: la web se levanta solo durante las sesiones de trabajo y la carga diaria está desactivada.

## Capturas

| | |
|---|---|
| ![Resumen de la red con mapa](documentation/images/network.png) Resumen de la red | ![Ficha de un recorrido con su trazado y paraderos](documentation/images/route.png) Ficha de recorrido |
| ![Burbuja del asistente respondiendo](documentation/images/assistant.png) Asistente | ![Fases de un pipeline](documentation/images/pipelines.png) Fases del pipeline |

## Qué hace

- **Transporte:** mapa de intensidad de servicio, comparaciones, paraderos, recorridos, empresas y tiempos; fichas de cada recorrido y paradero; qué recorridos cambiaron cada mes.
- **Datos y operación:** catálogo con linaje, explorador SQL, pipelines (con cargas a pedido), revisión de cuarentena, fuentes, monitoreo y calidad.
- **Administración:** usuarios, roles, áreas de analistas, auditoría y segundo factor (TOTP).

## Arquitectura

```mermaid
flowchart LR
  redcl["APIs públicas de red.cl"]
  subgraph ingesta["Ingesta"]
    sched["EventBridge Scheduler<br/>04:00"] --> planner["Lambda planner"]
    planner --> sqs["SQS FIFO + DLQ"] --> fetcher["Lambda fetcher"]
  end
  redcl --> planner
  redcl --> fetcher
  subgraph pipeline["Step Functions (04:30 o a pedido)"]
    finalizer["Lambda finalizer<br/>revisión"] --> glue["Glue PySpark"] --> dbt["dbt en Lambda<br/>+ Athena"] --> publisher["Lambda publisher"]
  end
  subgraph lake["Data lake en S3"]
    candidates[("Candidatos")]
    bronze[("Bronze<br/>JSON")]
    silver[("Silver<br/>Parquet")]
    gold[("Gold<br/>historial SCD2")]
    serving[("serving/")]
  end
  fetcher -- "solo si cambió" --> candidates --> finalizer
  finalizer -- "limpio" --> bronze
  finalizer -- "anómalo: caso retenido" --> serving
  bronze --> glue --> silver --> dbt --> gold --> publisher --> serving
  subgraph web["Web (solo durante una sesión)"]
    user(["Navegador"]) --> cf["CloudFront"] --> app["Next.js en Lambda"]
        cf --> assets[("S3: archivos estáticos")]
  end
  serving --> app
  app --> rds[("RDS PostgreSQL<br/>usuarios y auditoría")]
  app --> cognito["Cognito"]
  app --> athena["Athena + Glue Data Catalog"]
  app --> bedrock["Bedrock<br/>Nova Lite"]
  app -- "cargas y decisiones" --> operator["Lambda operador"]
  operator --> planner
  operator -- "aprobado" --> bronze
  operator -- "inicia el pipeline" --> finalizer
```

El pipeline reconstruye Silver y Gold solo si hay algo nuevo en Bronze (o si se fuerza). La Lambda web vive en una VPC y sale a internet por una instancia NAT que existe solo durante la sesión. Todo se define con Terraform. Detalle en el [diseño técnico](documentation/architecture/mvp-design.md) y el [contrato de cuarentena y cargas](documentation/architecture/quarantine-contract.md).

## Decisiones de ingeniería

El [registro de decisiones](documentation/decisions/README.md) guarda cada una con las alternativas descartadas. Las principales:

| Decisión | Por qué |
|---|---|
| **Ingesta respetuosa** (003, 004): 1 request cada 3 s, sin paralelismo, User-Agent identificable, backoff ante 429/5xx y corte tras 5 fallos seguidos. Solo se guarda lo que cambió | La API es de un tercero. Una cola FIFO con un solo grupo serializa un barrido que no cabe en una sola Lambda |
| **Cuarentena** (032): lo anómalo se retiene hasta que un administrador lo aprueba o rechaza; si cambia más del 30 % de los recorridos o desaparece más del 5 % de la lista, se retiene todo el barrido | Nada anómalo llega a la web sin que alguien lo vea, sin costo fijo |
| **Capa de servicio en S3** (017): la web lee archivos publicados, PostgreSQL queda para lo transaccional | La base está apagada fuera de las sesiones; S3 está siempre disponible |
| **Permisos por página** (022, 026, 028): se comprueban en el servidor en cada página, acción y exportación. Lo no declarado se niega y una URL sin permiso responde igual que una inexistente | Ocultar enlaces del menú no protege nada |
| **Asistente de solo lectura** (037): herramientas fijas que exigen el permiso de su página, sin SQL libre; no muestra cifras que no estén en los datos; topes de 30 preguntas por persona y día, USD 0,10 al día y USD 1 al mes; apagado por defecto | No amplía lo que la persona ya puede ver y su gasto queda acotado |
| **Web efímera** (006, 033): la NAT, la Lambda web y CloudFront se crean y destruyen por sesión; RDS se detiene. Sin NAT Gateway ni balanceador | Nada que cobre por hora queda encendido sin uso, salvo por descuido |

## Calidad y pruebas

- [CI](.github/workflows/ci.yml) en cada pull request y push a `main`, sin credenciales de AWS:
  - Ingesta y Silver: ruff y pytest; la ingesta usa respuestas guardadas, nunca la API en vivo.
  - Web: lint, tipos, pruebas con Vitest, build y recorridos en navegador con Playwright (permisos, teclado y accesibilidad con axe) sobre PostgreSQL y AWS simulado.
  - Terraform: formato, validación y prueba de las dependencias del plan de sesión.
- Datos: reglas de esquema y valores antes de publicar, y pruebas de dbt al construir Gold.
- Operación: hasta ocho alarmas por correo (cadena diaria, DLQ y errores de Lambda).

## Costos

Tope duro del proyecto: **USD 20 en total**. AWS Budgets avisa al 50 % y 80 % de gasto real y si se proyecta superar el tope; avisa, no bloquea.

Estimaciones con precios de lista de us-east-2 al 2026-12-07, antes de créditos ([detalle](documentation/operations/reconstruccion-aws.md#6-costos-us-east-2-lista-oficial-publicada-al-2026-12-07-antes-de-créditos)):

| Escenario | USD al mes (aprox.) |
|---|---|
| 48 h de web e ingesta diaria | 4,65 |
| Ingesta diaria sin sesiones web | 3,20 |
| Sin sesiones ni ingesta | 2,40 |

## Cómo ejecutarlo

Requisitos: Docker, GNU make, Node.js 26, Python 3.13 + [uv](https://docs.astral.sh/uv/); para AWS, además Terraform y AWS CLI v2.

**Pruebas, sin cuenta AWS:**

```bash
make web-install ingest-test processing-test web-check
```

Las pruebas que necesitan PostgreSQL se omiten en local si no se define `RSD_AUTH_TEST_POSTGRES_PORT`. Los recorridos en navegador usan AWS simulado: ver [web/README.md](web/README.md#pruebas-de-navegador).

**Aplicación en modo desarrollo:**

```bash
make env          # crea .env desde .env.example (completar los valores)
make web-install  # dependencias de la web
make db-migrate   # PostgreSQL local y migraciones
make web-dev      # http://localhost:3000 (make help lista todas las tareas)
```

Iniciar sesión y ver datos requiere Cognito y el data lake ya desplegados en AWS.

**En AWS** (`aws login`, región `us-east-2`; desde cero, ver [reconstrucción](documentation/operations/reconstruccion-aws.md)):

| Tarea | Comando |
|---|---|
| Abrir una sesión web / cerrarla conservando los datos | `make dev-up` / `make dev-down` |
| Cerrar el barrido y reconstruir (`FORCE=1` aunque no haya cambios) | `make pipeline-run` |
| Publicar solo la capa de servicio | `make pipeline-publish` |
| Publicar la imagen de dbt y aplicar la orquestación | `make dbt-image` |

Hay además dos workflows manuales con OIDC ([sesión web](.github/workflows/dev-session.yml) e [imagen de dbt](.github/workflows/publish-dbt-image.yml)), que requieren [habilitar el despliegue desde GitHub](infrastructure/terraform/README.md#habilitar-el-despliegue-desde-github).

## Lo que no hace, a propósito

- No es un servicio de producción: sin redundancia, WAF ni límite de peticiones.
- Sin NAT Gateway, ALB, EKS, MSK, Redshift ni EMR, por presupuesto.
- El asistente no ejecuta SQL libre, no usa agentes ni bases de conocimiento y no guarda conversaciones.
- No muestra demanda, intervalos efectivos ni desempeño: la publicación de red.cl no los sostiene (030).
- El data lake no tiene versionado ni copia fuera de la cuenta, y las restauraciones no se han ensayado.
- El segundo factor no es obligatorio (031).

## Estructura, stack y datos

`ingestion/` (ingesta, cuarentena y operador), `processing/` (Glue, publicación y dbt), `web/` ([Next.js](web/README.md)), `infrastructure/terraform/` ([infraestructura](infrastructure/terraform/README.md)), `scripts/` y `documentation/`.

**Stack:** Python · PySpark · dbt Core · AWS (S3, Lambda, SQS, EventBridge, Step Functions, Glue, Athena, RDS, Cognito, CloudFront, Bedrock) · Next.js · TypeScript · Tailwind · shadcn/ui · Drizzle · MapLibre · ECharts · Terraform · Docker · GitHub Actions

La fuente son APIs públicas de red.cl que no son de este proyecto. Los archivos de `ingestion/tests/fixtures/` son una muestra pequeña de esas respuestas, incluida solo para las pruebas. Este proyecto no está afiliado a Red Metropolitana de Movilidad ni al DTPM. No hay una licencia ni condiciones de uso confirmadas para reutilizarlos ([detalle](documentation/research/fuentes-candidatas.md)).

El código se distribuye bajo la licencia [MIT](LICENSE), que no cubre los datos obtenidos de red.cl.
