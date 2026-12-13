# AGENTS.md

Instrucciones para cualquier agente de código (Claude Code, Codex, Gemini CLI, Antigravity) que trabaje en este repositorio.

## Proyecto
Plataforma de datos sobre la red de buses de Santiago (fuente: APIs públicas de red.cl) con un data lake en AWS (medallion: bronze/silver/gold) y una app web Next.js para administrarla y explorarla. Es un proyecto de portafolio y aprendizaje.

Diseño vigente: `documentation/architecture/mvp-design.md`. Decisiones: `documentation/decisions/`.

## Reglas no negociables
1. **Presupuesto AWS: nunca superar USD 20 en total.** Antes de agregar un recurso AWS, estima su costo con precios oficiales de **us-east-2**. Prohibido sin aprobación explícita: NAT Gateway, ALB, EKS, MSK, Redshift, EMR, RDS Proxy, KMS CMK, Secrets Manager, sesiones interactivas de Glue y cualquier recurso con costo fijo por hora que quede encendido.
2. **Región única: `us-east-2`.** La cuenta deniega las demás regiones.
3. **Respeto a las APIs de red.cl** (no son nuestras): como máximo 1 request cada 3 s, sin paralelismo, User-Agent identificable, backoff ante 429/5xx y corte tras errores consecutivos. En desarrollo y tests usa los fixtures guardados, nunca la API en vivo.
4. **Avance incremental:** primero bases sólidas, después funcionalidad de a poco. No implementes funcionalidades que no se hayan decidido.
5. **Sin secretos en el repo.** Configuración en `.env` (ignorado) o en SSM Parameter Store. Acceso local a AWS solo con `aws login`. El workflow manual de despliegue desde `main` usa credenciales temporales vía OIDC.

## Stack
- Datos: Python 3.13 + `uv`, AWS Lambda, SQS FIFO, EventBridge Scheduler, S3, Glue (PySpark), Glue Data Catalog, Athena, dbt Core (dbt-athena).
- Web: Next.js (App Router) + TypeScript + Tailwind + Drizzle ORM + PostgreSQL. Desplegada como contenedor en Lambda detrás de CloudFront.
- Infra: Terraform (`infrastructure/terraform`), Docker, GitHub Actions.
- Base local: PostgreSQL en Docker (`docker compose up -d`).

## Convenciones
- Código, identificadores y commits en inglés. Documentación en español.
- Commits: Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `infra:`...).
- Todo recurso AWS se crea con Terraform y lleva los tags `Project`, `Environment` y `ManagedBy`.
- Cada decisión de arquitectura relevante se registra en `documentation/decisions/`.

## Skills
Las skills son de terceros y no se versionan; se instalan en `.agents/skills/` (y en `.claude/skills/` las que Claude no tiene como plugin):
- AWS: skills oficiales de `aws/agent-toolkit-for-aws`.
- Frontend: `vercel-react-best-practices`, `vercel-composition-patterns` y `web-design-guidelines` (Vercel), `shadcn` (shadcn/ui) y `frontend-design` (Anthropic).

Las versiones están fijadas en `skills-lock.json` y se restauran con `npx skills install`. Úsalas al trabajar en esas áreas. Componentes UI: shadcn/ui; gráficos: Apache ECharts.
