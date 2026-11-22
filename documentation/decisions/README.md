# Registro de decisiones

Formato corto: decisión, alternativas descartadas y motivo. Las decisiones nuevas se agregan al final.

| # | Fecha | Decisión | Descartado | Motivo |
|---|---|---|---|---|
| 001 | 2026-11-21 | Región `us-east-2` | us-east-1 | Es la *home region* de la cuenta; las demás devuelven AccessDenied. |
| 002 | 2026-11-21 | Cuenta en Free plan (USD 100 en créditos, vence 2027-05-21), límite duro de USD 20 | Paid plan | Riesgo de cobro nulo. La cuenta es desechable: el entregable es el repositorio. |
| 003 | 2026-11-21 | Barrido diario de red.cl a las 04:00 CLT, 1 request cada 3 s, guardando solo lo que cambia (hash) | Rotación de 28 días; señales cada hora | Detecta cualquier cambio en ≤ 1 día con una carga baja y en horario valle. La API no expone ETag, Last-Modified ni webhooks. |
| 004 | 2026-11-21 | SQS FIFO con un solo `MessageGroupId` para serializar el fetcher | Reserved concurrency = 1; una sola Lambda | Un barrido toma ~21 min (> 15 min, el máximo de Lambda) y las cuentas nuevas suelen no permitir reserved concurrency. |
| 005 | 2026-11-21 | RDS PostgreSQL db.t4g.micro privado, con start/stop por sesión | Aurora Serverless v2 + Data API | Elección del equipo. |
| 006 | 2026-11-21 | Next.js en contenedor (ECR) sobre Lambda + CloudFront | ECS Fargate; Amplify; S3 estático | HTTPS sin costo, costo 0 en reposo y sin ALB. La app necesita SSR y route handlers. |
| 007 | 2026-11-21 | Step Functions se pospone a la fase 4 | Usarlo desde el inicio | Aún no hay dependencias que orquestar. |
| 008 | 2026-11-21 | Red sin NAT: endpoint gateway de S3 + endpoints de interfaz solo durante las sesiones | NAT Gateway; RDS público | El NAT cuesta más de USD 30 al mes. Un RDS público expone el puerto 5432. |
| 009 | 2026-11-21 | Drizzle ORM | Prisma | Bundle liviano para Lambda y migraciones SQL versionadas. |
| 010 | 2026-11-21 | Un solo job de Glue (bronze→silver); Gold con dbt-athena | Todo en Glue; todo en dbt | El volumen (~31 MB) no justifica más Spark, pero el portafolio debe mostrar Glue. |
| 011 | 2026-11-21 | Los jobs de Spark se validan directamente en AWS (~USD 0,02 por ejecución); la lógica se prueba como Python puro | Imagen Docker oficial de Glue 5 en local | La imagen ocupa 12 GB de disco. La lógica ya está cubierta por tests sin Spark. |
| 012 | 2026-11-21 | Workgroup de Athena sin `enforce_workgroup_configuration` (se mantiene el tope de 1 GB por consulta) | Forzar la configuración del workgroup | Con la configuración forzada, dbt-athena escribía las tablas Gold bajo `athena-results/`, que expira a los 7 días. |
| 013 | 2026-11-22 | Despliegue manual de la web desde `main` en GitHub Actions vía OIDC. El acceso local sigue usando `aws login`. | Claves AWS guardadas en GitHub | Credenciales temporales para un workflow y un entorno, sin costo fijo adicional por IAM ni STS. |
