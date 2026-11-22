# Fuentes de datos candidatas (exploración, 2026-11-22)

Objetivo: reemplazar las métricas **simuladas** de las pestañas Paraderos, Recorridos, Empresas y Tiempos por datos reales. Nada de esto está implementado; cada fuente requiere decidirlo antes (regla 4 de `AGENTS.md`).

| Fuente | Qué aportaría | Estado | Veredicto |
|---|---|---|---|
| **GTFS oficial de la DTPM** (Red, Metro, EFE): ZIP publicado en dtpm.cl («GTFS vigente») y catalogado en Mobility Database (feeds `mdb-2450`, `mdb-3357`, `mdb-3127`) | Horarios por viaje (`stop_times`), **frecuencias por franja** (`frequencies.txt`), trazados y paraderos oficiales. Permite frecuencia real por hora y zona, tiempo de viaje programado por recorrido y velocidad comercial programada. Reemplazaría la mitad simulada de **Tiempos** y **Recorridos**. | ✅ Público. Versiones semestrales (por ejemplo, la vigente hasta diciembre de 2026). | **Recomendada como siguiente fuente.** Se descarga **una vez por versión**: carga mínima, sin el problema de cortesía de una API. Licencia por confirmar antes de usarla. |
| **Subidas por paradero y matrices origen-destino** (validaciones bip! + GPS, DTPM) | Demanda real por paradero, perfiles de carga y ocupación: reemplazaría **Paraderos** y la demanda de **Recorridos**. | ❓ La DTPM las produce (ver la presentación de Gschwender), pero no encontré una descarga pública vigente; fuentes de terceros indican que requieren un acuerdo con la DTPM. | Confirmar en dtpm.cl si hay descargas; si no, pedirlas formalmente o buscarlas en datos.gob.cl. |
| **Tiempo real Red Movilidad** («¿Cuándo llega?», QR de paraderos, SMS, app) | Posición y llegada de buses: regularidad y puntualidad reales para **Empresas** y **Tiempos**. | ⚠️ Solo canales para usuarios finales; no hay una API pública documentada ni GTFS-Realtime abierto. | **No usar** sin permiso: consultarla de forma automatizada sería abusar de un servicio ajeno (regla 3). Escribir al MTT o a Red si interesa. |
| **OpenStreetMap** (relaciones de rutas de buses, wiki CL-DTPM-Routes) | Comparar los trazados de red.cl con OSM; control de calidad. | ✅ Abierto (ODbL). | Opcional, como chequeo de calidad. |

## Próximo paso sugerido

1. Confirmar la licencia del GTFS de la DTPM y su URL estable.
2. Diseñar su ingesta como una **segunda fuente**: Bronze `dtpm/gtfs/version=…/*.txt`, Silver con las tablas GTFS y Gold con las frecuencias por hora y los tiempos programados. Debe incluir la decisión de arquitectura y el costo (es un archivo, ~centavos).
3. Reemplazar, pestaña por pestaña, las métricas simuladas que el GTFS cubre, quitando su marca «Simulado».

## Fuentes consultadas

- [Mobility Database: feed DTPM mdb-2450](https://mobilitydatabase.org/feeds/mdb-2450) · [mdb-3357](https://mobilitydatabase.org/feeds/mdb-3357) · [mdb-3127](https://mobilitydatabase.org/feeds/gtfs/mdb-3127)
- [Transitland: transantiago~metrodesantiago](https://www.transit.land/feeds/f-66jc-transantiago~metrodesantiago)
- [TUMI Data Hub: GTFS Santiago de Chile](https://hub.tumidata.org/dataset/gtfs-santiago-de-chile)
- [Gschwender (DTPM): uso de datos pasivos (PDF)](https://cims3.dc.uba.ar/CIMS3/Gschwender.pdf)
- [OSM wiki: CL-DTPM-Routes](https://wiki.openstreetmap.org/wiki/Chile/Public_Transport/Analysis/CL-DTPM-Routes)
- [ChileAtiende: tiempo de llegada de un bus](https://chileatiende.gob.cl/fichas/23543-tiempo-de-llegada-de-un-bus-del-sistema-de-transporte-publico-metropolitano)
