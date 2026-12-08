# Modernización visual y movimiento estratégico — Investigación

> **Implementado el 2026-12-08** (PR #33 y #34): estela de trazado y baliza en los mapas (con un marcador HTML y CSS, no `StyleImageInterface`), transiciones con `<ViewTransition>`, línea de flujo en Pipelines y linaje en tres columnas, transición de datos en ECharts, haz de luz (`.beam`) y conteo de cifras (componente propio, sin `@number-flow/react`). **No implementado:** animaciones ligadas al scroll (idea 7).
> El haz propuesto en la idea 5 (borde cónico animado) repintaba la tarjeta completa y era muy lento sin GPU; quedó como un brillo superior que solo anima `transform` y `opacity`.
>
> El resto del documento es la investigación original, escrita antes de implementar.

Contexto actual (`web/src`): plataforma *dark-only* (`#0b0b0c` / `#141415` / `#101011`, acento `#ff4d61`, tipografía Instrument Sans + Geist Mono, superficie `.board-surface` con matriz de puntos). Ya cuenta con `page-enter`, indicador deslizante en `AnalysisTabs`, reproducción de bus en `RouteExplorer` y respeto base a `prefers-reduced-motion` en CSS, `MapCanvas` y `EChart`. El objetivo es sumar toques futuristas y movimiento **solo en momentos clave**, sin dependencias pesadas ni perder legibilidad de herramienta de datos.

## 1. Referentes reales y cómo lo implementan

- **Linear (UI dark y precisión visual)** — [How we redesigned the Linear UI (part II)](https://linear.app/now/how-we-redesigned-the-linear-ui): destaca por jerarquía de contraste, grises oscuros cálidos y superficies limpias que evitan ruido visual. Lo lograron migrando el sistema de temas al espacio perceptual **LCH** (3 entradas: base, acento y contraste) para mantener luminosidad consistente y subir el contraste de texto e íconos en modo oscuro. *(Inferencia: los bordes luminosos sutiles en tarjetas destacadas suelen resolverse con pseudoelementos CSS y gradientes con `@property`, no con `box-shadow` animado).*
- **Vercel / Emil Kowalski (criterio de movimiento)** — [Great Animations](https://emilkowal.ski/ui/great-animations): destaca por interfaces percibidas como instantáneas y sobrias. Técnica: curvas `ease-out` por debajo de `300 ms` y dosificación estricta ("toda animación necesita un propósito"; si todo se mueve, nada destaca).
- **Rauno Freiberg (microinteracciones de precisión)** — [Invisible Details of Interaction Design](https://rauno.me/craft/interaction-design): destaca por transiciones que responden a la intención del usuario sin robar atención al contenido. Técnica: continuidad espacial entre estados, inercia breve y retroalimentación inmediata en controles frecuentes.
- **Mini Tokyo 3D (visualización de transporte público)** — [nagix/mini-tokyo-3d](https://github.com/nagix/mini-tokyo-3d): destaca por mostrar miles de vehículos en vivo sobre un mapa oscuro sin saturar. Técnica: WebGL sobre mapa vectorial (Mapbox GL + Three.js/deck.gl), interpolación continua entre lecturas y visibilidad dependiente del zoom. *(Para nuestro caso 2D sin tiempo real de GPS, basta con las capas nativas de MapLibre 6).*
- **MapLibre GL JS 6 (animación nativa en mapa)** — [Animated icon (`StyleImageInterface`)](https://maplibre.org/maplibre-gl-js/docs/examples/add-an-animated-icon-to-the-map/) y [Gradient line (`line-gradient`)](https://maplibre.org/maplibre-gl-js/docs/examples/create-a-gradient-line-using-an-expression/): permiten balizas pulsantes dibujadas en un `<canvas>` 2D con `map.triggerRepaint()` y estelas degradadas con `lineMetrics: true` y `['line-progress']`, sin añadir `deck.gl` ni WebGL manual.
- **Apache ECharts 6 (transiciones de datos)** — [Data Transition Handbook](https://echarts.apache.org/handbook/en/how-to/animation/transition/): ECharts interpola posición, escala y forma al actualizar `setOption`. Hoy `web/src/components/charts/echart.tsx` pasa `{ notMerge: true }`, lo que reinicia series en vez de morphing fluido.
- **Plataforma web nativa (React 19.3 + CSS moderno)** — [React `<ViewTransition>`](https://react.dev/reference/react/ViewTransition), [CSS `@property`](https://developer.mozilla.org/en-US/docs/Web/CSS/@property) y [CSS Scroll-driven animations](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_scroll-driven_animations): cubren transiciones entre vistas, bordes cónicos animados en GPU y revelado al hacer scroll con **0 kB** de JS adicional.
- **Librería ligera opcional para KPIs** — [barvian/number-flow](https://github.com/barvian/number-flow) (`@number-flow/react` v0.6.2, **6.27 kB gzip**, licencia **MIT**, sin dependencias pesadas): transición tipo odómetro para cifras tabulares cuando cambian filtros.

## 2. Shortlist priorizada (7 ideas concretas para nuestra app)

### 1. Estela luminosa de trazado y baliza pulsante nativa en MapLibre
- **Dónde:** `/routes/[code]` (`RouteExplorer`), `/network` (`NetworkMap`), `/quarantine` (`ComparisonMap`), `/stops/[code]` (`StopMap`).
- **Técnica:** Habilitar `lineMetrics: true` en la fuente GeoJSON del recorrido para aplicar `line-gradient` con `['line-progress']` (estela progresiva en reproducción y contraste antes/después en Cuarentena); usar `StyleImageInterface` solo para el paradero seleccionado o focos críticos en el mapa.
- **Esfuerzo:** Medio (1–2 días).
- **Rendimiento:** Alto; mantener el trazado animado en una fuente dedicada y limitar `triggerRepaint()` únicamente mientras haya una baliza activa o reproducción en curso.
- **Accesibilidad:** Con `prefers-reduced-motion: reduce`, desactivar el pulso (`triggerRepaint` único) y mostrar trazo sólido; mantener contraste ≥ 3:1 entre trazado y mapa base oscuro y preservar la navegación por teclado del slider y la lista de paraderos.

### 2. Transiciones compartidas con `<ViewTransition>` de React 19
- **Dónde:** Navegación `/routes` → `/routes/[code]` (`route-sign`), `/catalog` → `/catalog/[database]/[table]`, y subvistas de `/network/*`.
- **Técnica:** Aprovechar `<ViewTransition name="...">` nativo (ya disponible en `react@19.3.1` y `next@16.5.0`) para dar continuidad al código de recorrido o encabezado de tabla al entrar al detalle, afinando `::view-transition-old/new` a `200–240 ms` con `--ease-out-soft`.
- **Esfuerzo:** Bajo–Medio (1 día).
- **Rendimiento:** Muy alto (0 kB de JS extra; compositing nativo del navegador; degradación limpia si no hay soporte).
- **Accesibilidad:** Envolver reglas `::view-transition-*` en `@media (prefers-reduced-motion: no-preference)`; asegurar que el foco de teclado no se pierda tras el cambio de ruta.

### 3. Conectores de flujo vivo en Pipelines y grafo compacto en Linaje
- **Dónde:** `/pipelines` (`PipelinePhases`) y `/catalog/[database]/[table]` (`DatasetLineage`).
- **Técnica:** Añadir conectores SVG entre las 4 fases (`Ingesta → Silver → Gold → Red`) con pulso `stroke-dashoffset` CSS **solo** en la fase con estado `running`; transformar la lista `<dl>` de `DatasetLineage` en un diagrama SVG/HTML de 3 columnas (fuentes → tabla actual → consumidores) con resaltado de aristas en `:hover` y `:focus-within`.
- **Esfuerzo:** Bajo–Medio (1 día).
- **Rendimiento:** Excelente (SVG ligero + CSS `transform`/`stroke-dashoffset`, sin librería de grafos).
- **Accesibilidad:** Pausar `stroke-dashoffset` con `prefers-reduced-motion: reduce`; mantener la semántica de lista/enlaces navegables con `Tab` y estados de foco visibles (`outline-ring`) sin depender solo del color para indicar estado.

### 4. Transiciones nativas de datos en Apache ECharts
- **Dónde:** `/overview`, `/network/*` (`network-charts`, `network-trends`, `analysis/*`) y `/quality` (`quality-trend-chart`).
- **Técnica:** En `web/src/components/charts/echart.tsx`, permitir actualización incremental (`notMerge: false` o `replaceMerge: ['series']`) junto a `id` estable y `universalTransition: true` al alternar filtros (`Segmented`, comuna, operador) para que barras y líneas interpolen en vez de redibujarse en seco.
- **Esfuerzo:** Bajo (medio día).
- **Rendimiento:** Alto (canvas nativo ya cargado bajo demanda con `IntersectionObserver`; mantener `animationDurationUpdate` en `260–320 ms`).
- **Accesibilidad:** Conservar el corte `animation: false` ya existente cuando `prefers-reduced-motion: reduce`; verificar contraste ≥ 3:1 en series secundarias (`--chart-4`, `--chart-5`) y tooltip legible.

### 5. Borde especular y foco atmosférico en tarjetas hero y alertas
- **Dónde:** Hero de `/overview` (`.overview-activity`), KPI principal `StatTile surface="board"`, y tarjetas de alerta crítica en `/monitoring` y `/quarantine`.
- **Técnica:** Registrar `@property --beam-angle { syntax: '<angle>'; ... }` para un haz de 1 px con `conic-gradient` y `color-mix(in oklab, var(--identity-accent) ...)` que solo se activa en `:hover`, `:focus-within` o estado crítico puntual (máximo 1–2 superficies por vista).
- **Esfuerzo:** Bajo (medio día).
- **Rendimiento:** Bueno si se aplica sin `filter: blur()` animado en bucle infinito y restringido a 1–2 contenedores con `isolation: isolate`.
- **Accesibilidad:** Detener la rotación con `prefers-reduced-motion: reduce` dejando un borde estático nítido; nunca reducir el contraste del texto ni ocultar el anillo `:focus-visible`.

### 6. Cifras tabulares fluidas al filtrar (`@number-flow/react` opcional)
- **Dónde:** `StatTile` en `/overview`, `/network/*` y `/monitoring` cuando cambian filtros o se refrescan métricas.
- **Técnica:** Integrar `@number-flow/react` (**6.27 kB gzip**, **MIT**) sobre valores numéricos con `tabular-nums` para transiciones limpias de dígitos. Alternativa **0 kB**: transición breve de opacidad/desplazamiento (`150 ms`) al cambiar el dato.
- **Esfuerzo:** Bajo (medio día).
- **Rendimiento:** Alto; evitar animar en la primera carga SSR y restringirlo a KPIs principales (3–4 por vista, nunca en celdas de tabla).
- **Accesibilidad:** `@number-flow/react` respeta `prefers-reduced-motion` (confirmar prop `respectMotionPreference`); mantener el valor real accesible para lectores de pantalla sin duplicar anuncios ni generar ruido en `aria-live`.

### 7. Revelado progresivo y señal de progreso con CSS Scroll-driven
- **Dónde:** `/network/compare`, `/routes/[code]` (lista larga de paraderos) y `/explorer` (resultados extensos).
- **Técnica:** Usar `animation-timeline: scroll()` para una línea de progreso de 2 px bajo la cabecera pegajosa y `animation-timeline: view()` (`animation-range: entry 0% entry 20%`) para revelar paneles secundarios sin listeners JS.
- **Esfuerzo:** Bajo (medio día).
- **Rendimiento:** Muy alto (ejecutado en el compositor del navegador; cero impacto en el hilo principal).
- **Accesibilidad:** Encapsular en `@supports (animation-timeline: view())` y `@media (prefers-reduced-motion: no-preference)` para que navegadores sin soporte o usuarios con movimiento reducido vean el contenido estático de inmediato.

## 3. Qué evitar

- **Neón, glassmorphism pesado y brillo en todas las tarjetas:** destruye la jerarquía visual, degrada el contraste y hace lenta la lectura en tablas densas (`/explorer`, `/catalog`, `/admin`).
- **Animaciones infinitas compitiendo en pantalla:** más de un pulso activo a la vez cansa la vista y dispara consumo de GPU/batería (especialmente `filter: blur()` animado o `map.triggerRepaint()` permanente).
- **Dependencias 3D o de física innecesarias:** evitar `three.js`, `deck.gl` o librerías pesadas de animación mientras MapLibre 6, ECharts 6, React `<ViewTransition>` y CSS nativo cubran el alcance.
- **Animar tablas, filas SQL o entradas repetitivas:** en `/explorer`, `/quarantine`, `/sources` y `/admin` la velocidad percibida vale más que el espectáculo; nunca usar `transition: all` ni duraciones > `350 ms` en controles interactivos.
- **Copiar identidad ajena o romper el sistema actual:** mantener nuestra paleta oscura y el acento rojo de Red Santiago en vez de importar morados/azules genéricos "estilo IA".
