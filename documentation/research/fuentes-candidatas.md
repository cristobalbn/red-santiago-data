# Fuentes de datos candidatas (exploración, 2026-11-22)

Este documento evalúa fuentes candidatas para ampliar los indicadores que se pueden calcular con la publicación de red.cl. Incorporar una fuente requiere una decisión previa.

| Fuente | Qué aportaría | Estado | Veredicto |
|---|---|---|---|
| **GTFS oficial de la DTPM** (Red, Metro, EFE): ZIP publicado en dtpm.cl («GTFS vigente») y catalogado en Mobility Database (feeds `mdb-2450`, `mdb-3357`, `mdb-3127`) | Horarios por viaje (`stop_times`), **frecuencias por franja** (`frequencies.txt`), trazados y paraderos oficiales. Permite calcular frecuencia por hora y zona, tiempo de viaje por recorrido y velocidad comercial a partir de la programación. | ✅ Público. Versiones semestrales (por ejemplo, la vigente hasta diciembre de 2026). | **Recomendada como siguiente fuente.** Se descarga **una vez por versión**: carga mínima, sin el problema de cortesía de una API. ⛔ **Bloqueada:** no hay licencia ni condiciones de uso publicadas (ver abajo, 2026-12-07). |
| **Subidas por paradero y matrices origen-destino** (validaciones bip! + GPS, DTPM) | Demanda real por paradero, perfiles de carga y ocupación: reemplazaría **Paraderos** y la demanda de **Recorridos**. | ❓ La DTPM las produce (ver la presentación de Gschwender), pero no encontré una descarga pública vigente; fuentes de terceros indican que requieren un acuerdo con la DTPM. | Confirmar en dtpm.cl si hay descargas; si no, pedirlas formalmente o buscarlas en datos.gob.cl. |
| **Tiempo real Red Movilidad** («¿Cuándo llega?», QR de paraderos, SMS, app) | Posición y llegada de buses: regularidad y puntualidad reales para **Empresas** y **Tiempos**. | ⚠️ Solo canales para usuarios finales; no hay una API pública documentada ni GTFS-Realtime abierto. | **No usar** sin permiso: consultarla de forma automatizada sería abusar de un servicio ajeno (regla 3). Escribir al MTT o a Red si interesa. |
| **OpenStreetMap** (relaciones de rutas de buses, wiki CL-DTPM-Routes) | Comparar los trazados de red.cl con OSM; control de calidad. | ✅ Abierto (ODbL). | Opcional, como chequeo de calidad. |

## Licencia del GTFS de la DTPM: no confirmada (2026-12-07)

El usuario aprobó incorporar el GTFS como segunda fuente, con la condición de confirmar primero que su uso está permitido. **No se pudo confirmar**, así que no hay ingesta, parser ni datos guardados (tampoco se descargó el ZIP), y no hay una decisión registrada sobre el GTFS.

| Fuente revisada | Resultado |
|---|---|
| [DTPM: GTFS vigente](https://www.dtpm.cl/index.php/gtfs-vigente) y [GTFS históricos](https://www.dtpm.cl/index.php/programas-de-operaciones/gtfs-historicos) | Descarga abierta. La página describe el consumo interoperable de GTFS en aplicaciones, sin especificar licencia ni condiciones de redistribución, derivados o uso comercial. |
| [DTPM: descripción del GTFS (PDF, 2026-02-10)](https://www.dtpm.cl/descargas/gtfs/Descripcion%20GTFS%20estatico%20DTPM_20260210.pdf) | Describe los 12 archivos y dice que alimenta apps como Google Maps y la App Red. No concede permisos. |
| datos.gob.cl (búsquedas por `gtfs`, `DTPM` y `transantiago` en su API) | Sin resultados. |
| [Mobility Database `mdb-3357`](https://mobilitydatabase.org/feeds/mdb-3357) | Su campo de licencia solo enlaza a la página «GTFS vigente». |
| [robots.txt de dtpm.cl](https://www.dtpm.cl/robots.txt) | No restringe `/descargas/`; esto no otorga derechos de reutilización. |

**URL:** la página estable es `https://www.dtpm.cl/index.php/gtfs-vigente`. El enlace al ZIP cambia con cada versión; al 2026-12-07 era `https://www.dtpm.cl/descargas/gtfs/GTFS_20261114_v2.zip` (vigente desde el 14 de noviembre de 2026). Mobility Database va atrasado respecto de esa versión.

**Qué falta:** una respuesta escrita de la DTPM, o una licencia publicada. Canales: [Portal de Transparencia (DTPM)](https://www.portaltransparencia.cl/PortalPdT/directorio-de-organismos-regulados/?org=AN001) o [atencion.red.cl](https://atencion.red.cl/). Texto sugerido (lo envía el usuario):

> Estoy desarrollando un proyecto de portafolio, sin fines de lucro, sobre la red de transporte público de Santiago. Quisiera usar el GTFS estático que publican en dtpm.cl/index.php/gtfs-vigente. ¿Bajo qué licencia o condiciones se puede usar? En particular: ¿puedo descargar cada versión, almacenarla, transformarla y mostrar resultados derivados (frecuencias, horarios y tiempos de viaje programados) en una aplicación web, y qué atribución exigen?

## La fuente actual: red.cl

Las [condiciones generales de red.cl](https://www.red.cl/condiciones-de-uso-y-privacidad/) prohíben el uso comercial o lucrativo de los contenidos y restringen su alteración para fines distintos a los del sitio sin autorización previa de la DTPM. También exigen citar la fuente de la información publicada.

No se ha confirmado cómo se aplican esas condiciones a los endpoints que consulta la ingesta, la extracción automatizada, el almacenamiento y la publicación de datos derivados, ni al uso en un portafolio. La ingesta limita su ritmo y se identifica; esas medidas no sustituyen una confirmación de uso. Consultar a la DTPM antes de ampliar los usos.

## Próximo paso sugerido

1. Obtener de la DTPM la licencia o el permiso de uso del GTFS (ver arriba).
2. Diseñar su ingesta como una **segunda fuente**: Bronze `dtpm/gtfs/version=…/*.txt`, Silver con las tablas GTFS y Gold con las frecuencias por hora y los tiempos programados. Debe incluir la decisión de arquitectura y el costo (es un archivo, ~centavos).
3. Si se aprueba la incorporación de GTFS, definir qué indicadores programados se publicarán en Tiempos y Recorridos.

## Fuentes consultadas

- [Mobility Database: feed DTPM mdb-2450](https://mobilitydatabase.org/feeds/mdb-2450) · [mdb-3357](https://mobilitydatabase.org/feeds/mdb-3357) · [mdb-3127](https://mobilitydatabase.org/feeds/gtfs/mdb-3127)
- [Transitland: transantiago~metrodesantiago](https://www.transit.land/feeds/f-66jc-transantiago~metrodesantiago)
- [TUMI Data Hub: GTFS Santiago de Chile](https://hub.tumidata.org/dataset/gtfs-santiago-de-chile)
- [Gschwender (DTPM): uso de datos pasivos (PDF)](https://cims3.dc.uba.ar/CIMS3/Gschwender.pdf)
- [OSM wiki: CL-DTPM-Routes](https://wiki.openstreetmap.org/wiki/Chile/Public_Transport/Analysis/CL-DTPM-Routes)
- [ChileAtiende: tiempo de llegada de un bus](https://chileatiende.gob.cl/fichas/23543-tiempo-de-llegada-de-un-bus-del-sistema-de-transporte-publico-metropolitano)
