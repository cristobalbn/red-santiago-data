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

## Pruebas de navegador

Playwright usa Chromium, una base PostgreSQL de pruebas y datos de AWS simulados en local. Las pruebas no consumen credenciales ni llaman a red.cl. Desde `web/`, levanta la base dedicada y ejecuta:

```sh
docker run -d --rm --name rsd-browser-postgres -p 127.0.0.1:55432:5432 -e POSTGRES_USER=rsd_e2e -e POSTGRES_PASSWORD=rsd_e2e -e POSTGRES_DB=rsd_e2e postgres:17-alpine
npm ci
npx playwright install chromium
npm run build
npm run test:e2e
docker stop rsd-browser-postgres
```

La suite comprueba las vistas de la plataforma en tema claro y oscuro con axe.
También verifica con teclado el salto al contenido, la devolución del foco al
cerrar el menú móvil y los controles de paraderos y recorridos. Para ejecutar solo
esas pruebas, usa `npm run test:e2e -- accessibility` con la misma preparación.
