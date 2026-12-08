# Web — Red Santiago Data

Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + Drizzle (PostgreSQL). Tema oscuro único; gráficos con ECharts y mapas con MapLibre.

Desde la raíz del repositorio:

```bash
make web-install   # dependencias
make db-migrate    # PostgreSQL local + migraciones
make web-dev       # http://localhost:3000
make web-check     # lint + typecheck + tests
```

La configuración sale de `.env` (ver `.env.example`) y se valida en `src/server/env.ts`. Sin `OPERATOR_FUNCTION_NAME`, la app no puede pedir cargas ni decidir retenciones.

## Estructura

```text
src/
  app/(platform)/     páginas de la plataforma (layout con barra lateral)
  app/api/            auth, health y datos de red
  features/<dominio>/ componentes, casos de uso y esquemas
  components/         ui (shadcn), layout, charts, map, dashboard
  config/             navegación y tabla de acceso (access.ts)
  server/             solo servidor: env, auth, db, integraciones, auditoría
    db/schema.ts      modelo transaccional
    db/migrations/    migraciones SQL versionadas (npm run db:generate)
  proxy.ts            sesión, permisos y cabeceras
```

Toda página, route handler o Server Action nueva debe declararse en `config/access.ts`: lo no declarado se niega y `access.test.ts` falla (decisión 028).

## Pruebas de navegador

Playwright usa Chromium, una base PostgreSQL de pruebas y datos de AWS simulados en local. No consume credenciales ni llama a red.cl. Desde `web/`:

```sh
docker run -d --rm --name rsd-browser-postgres -p 127.0.0.1:55432:5432 -e POSTGRES_USER=rsd_e2e -e POSTGRES_PASSWORD=rsd_e2e -e POSTGRES_DB=rsd_e2e postgres:17-alpine
npm ci
npx playwright install chromium
npm run build
npm run test:e2e
docker stop rsd-browser-postgres
```

La suite comprueba accesibilidad con axe, uso con teclado (salto al contenido, foco del menú móvil, controles de paraderos y recorridos), permisos por perfil y la revisión de datos retenidos. Para ejecutar una parte: `npm run test:e2e -- accessibility`, con la misma preparación.
