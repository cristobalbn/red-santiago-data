# Red Santiago Data

Plataforma de ingeniería de datos sobre la red de buses de Santiago, construida en AWS con una aplicación web para administrarla y explorarla.

> **Estado:** fase 1, bases del proyecto. La infraestructura AWS se levanta solo durante las sesiones de trabajo, así que no hay una demo pública permanente.

## Qué hace
- **Ingesta respetuosa:** barrido diario de los 418 recorridos publicados por red.cl (1 request cada 3 s, de madrugada). Solo se guarda lo que cambió.
- **Data lake medallion en S3:** Bronze (JSON crudo y versionado), Silver (Parquet normalizado, con Glue/PySpark) y Gold (modelos dimensionales con historial SCD2, con dbt + Athena).
- **Calidad de datos:** validaciones de contrato, coordenadas, duplicados y horarios.
- **App web (Next.js):** estado de los pipelines, catálogo, calidad, exploración de datos y administración.

## Arquitectura
Ver [diseño del MVP](documentation/architecture/mvp-design.md) y [registro de decisiones](documentation/decisions/README.md).

```text
red.cl → EventBridge → Lambda → SQS FIFO → Lambda → S3 bronze
       → Glue (PySpark) → S3 silver → dbt + Athena → S3 gold
       → Next.js (Lambda + CloudFront) ↔ RDS PostgreSQL · Cognito
```

## Stack
AWS (S3, Lambda, SQS, EventBridge, Glue, Athena, RDS, Cognito, CloudFront, ECR, CloudWatch) · Python · PySpark · dbt Core · Next.js · TypeScript · Tailwind · Drizzle · PostgreSQL · Terraform · Docker · GitHub Actions

## Desarrollo local
Requisitos: Docker, GNU make, Node.js 22+, Python 3.13 + [uv](https://docs.astral.sh/uv/), Terraform y AWS CLI v2.

```bash
make env      # crea .env desde .env.example
make db-up    # PostgreSQL local
make help     # lista todas las tareas
```

## Costos
Diseñado para costar menos de USD 6 al mes en AWS (us-east-2), con todo lo que tiene costo por hora apagado fuera de las sesiones. El detalle está en el [diseño](documentation/architecture/mvp-design.md#10-costos-estimados-us-east-2-lista-de-precios-oficial-al-2026-11-21-antes-de-créditos).
