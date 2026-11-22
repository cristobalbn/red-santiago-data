# Web — Red Santiago Data

Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + Drizzle (PostgreSQL).

```bash
make web-install   # dependencias
make db-migrate    # PostgreSQL local + migraciones
make web-dev       # http://localhost:3000
make web-check     # lint + typecheck + tests
```

## Estructura
```text
src/
  app/(platform)/     rutas de la plataforma (layout con sidebar)
  components/ui/      componentes base de shadcn/ui
  components/layout/  sidebar, encabezados
  config/             navegación
  server/             código solo de servidor: env validado, db (Drizzle), integraciones
    db/schema.ts      modelo transaccional
    db/migrations/    migraciones SQL versionadas (drizzle-kit)
```
