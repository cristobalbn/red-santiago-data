# Red Santiago Data

Plataforma de ingeniería de datos sobre la red de buses de Santiago, construida en AWS con una aplicación web para administrarla y explorarla.

> **Estado:** MVP completo y funcionando de punta a punta. El pipeline corre solo todos los días; la web se levanta solo durante las sesiones de trabajo, así que no hay una demo pública permanente.

## Qué hace
- **Ingesta respetuosa:** barrido diario de los 418 recorridos publicados por red.cl (1 request cada 3 s, de madrugada). Solo se guarda lo que cambió.
- **Data lake medallion en S3:** Bronze (JSON crudo y versionado), Silver (Parquet normalizado, con Glue/PySpark) y Gold (modelos dimensionales con historial SCD2, con dbt + Athena).
- **Orquestación diaria sin intervención (Step Functions):** a las 04:30 cierra el barrido, reconstruye Silver y Gold solo si algo cambió (dbt corre en una Lambda con imagen de contenedor) y publica una **capa de servicio** en S3 que la web lee directamente. No hay botones de "sincronizar".
- **Calidad y alertas:** tests de dbt en cada build, alarmas por email si el pipeline falla o hay mensajes en la DLQ, y un presupuesto con tope de USD 20 para todo el proyecto.
- **App web (Next.js):**
  - **Red:** mapa de intensidad de servicio y trazados de los 417 recorridos, análisis por operador, comuna y hora, buscador de recorridos y ficha de cada recorrido (bus animado sobre el trazado, paraderos, combinaciones y horarios) y de cada paradero.
  - **Plataforma:** ejecuciones del pipeline, fuentes, monitoreo, catálogo, calidad, explorador SQL sobre Athena (con exportación a CSV) y administración de usuarios.
  - Tema claro y oscuro, diseño responsive y accesible.

## Arquitectura
Ver [diseño del MVP](documentation/architecture/mvp-design.md) y [registro de decisiones](documentation/decisions/README.md).

```text
04:00  red.cl → EventBridge → Lambda planner → SQS FIFO → Lambda fetcher → S3 bronze
04:30  Step Functions: cierre del barrido → Glue (PySpark) → S3 silver
                       → dbt + Athena (Lambda) → S3 gold → capa de servicio S3 (serving/)
web    Next.js (Lambda + CloudFront) ← serving/ (S3)   ·   RDS PostgreSQL (usuarios y auditoría)   ·   Cognito
```

## Stack
AWS (S3, Lambda, SQS, EventBridge, Glue, Athena, RDS, Cognito, CloudFront, ECR, CloudWatch) · Python · PySpark · dbt Core · Next.js · TypeScript · Tailwind · Drizzle · PostgreSQL · Terraform · Docker · GitHub Actions

## Operación

| Tarea | Comando |
|---|---|
| Levantar / bajar la web en AWS (con precalentamiento) | `make dev-up` / `make dev-down` |
| Lanzar el pipeline completo ahora | `make pipeline-run` (`FORCE=1` reconstruye aunque no haya cambios) |
| Publicar la imagen de dbt y aplicar la orquestación | `make dbt-image` |

## Desarrollo local
Requisitos: Docker, GNU make, Node.js 22+, Python 3.13 + [uv](https://docs.astral.sh/uv/), Terraform y AWS CLI v2.

```bash
make env      # crea .env desde .env.example
make db-up    # PostgreSQL local
make help     # lista todas las tareas
```

## Integración continua

GitHub Actions ejecuta [CI](.github/workflows/ci.yml) en cada pull request hacia `main` y en cada push a `main`. Comprueba la ingesta con fixtures, las transformaciones de Silver, el lint, los tipos, los tests y el build de la web, y el formato y la validez de Terraform. El workflow usa los archivos de bloqueo del repositorio e inicializa Terraform con el backend deshabilitado. Corre sin credenciales de AWS ni llamadas a la API de red.cl.

### Despliegue web por sesión

En **Actions → Dev web session**, ejecuta el workflow manual desde `main` con `start` después de que pase CI. El resumen muestra la URL una vez que responde el endpoint de salud. Al terminar, ejecuta `stop` para retirar la capa web y detener RDS. El runner se autentica en AWS vía OIDC, con [un rol limitado a dev](infrastructure/terraform/README.md#habilitar-el-despliegue-desde-github).

Desde el equipo local, los comandos equivalentes son `make dev-up` y `make dev-down`, con `aws login`.

### Publicación de la imagen de dbt

En **Actions → Publish dbt image**, ejecuta el workflow manual desde `main` después de que pase CI. La imagen queda en ECR con la etiqueta del commit y el resumen muestra su URI. Desde ese mismo commit, `make dbt-image` reutiliza la imagen publicada y aplica el cambio de orquestación con Terraform.

## Costos
Diseñado para costar menos de USD 6 al mes en AWS (us-east-2), con todo lo que tiene costo por hora apagado fuera de las sesiones. El pipeline diario cuesta centavos (Glue solo corre cuando cambia algún recorrido, ~USD 0,02) y un presupuesto de AWS avisa por email al 50 % y 80 % del tope de USD 20. El detalle está en el [diseño](documentation/architecture/mvp-design.md#10-costos-estimados-us-east-2-lista-de-precios-oficial-al-2026-11-21-antes-de-créditos).
