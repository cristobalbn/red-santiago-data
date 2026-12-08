# Cuarentena y cargas: contrato entre la web y el pipeline (decisión 032)

La ingesta no publica en Bronze lo que descarga: lo deja en espera, el finalizer lo revisa al cerrar
el barrido, publica lo limpio y retiene lo anómalo. La web lee los documentos de abajo y decide a
través de una única Lambda «operador» (`OPERATOR_FUNCTION_NAME`, invocación síncrona).

## Documentos en el data lake (la web solo lee)

### `serving/quarantine.json` (puede no existir: significa vacío)

```jsonc
{
  "updatedAt": "ISO",
  "open": [Case],      // pendientes
  "decided": [Case],   // últimos 50 aprobados o rechazados, más reciente primero
}
```

```jsonc
// Case
{
  "id": "route-101",            // ^[a-z]+(-[A-Za-z0-9]+)?$
  "kind": "values",             // "values" | "structure" | "contract" | "sweep"
  "status": "pending",          // "pending" | "approved" | "rejected"
  "revision": "a1b2c3d4e5f6",   // cambia si cambia lo retenido; se envía al decidir
  "title": "Recorrido 101: 40 % menos de paraderos",
  "createdAt": "ISO",
  "updatedAt": "ISO",
  "runId": "uuid",
  "approvable": true,           // false en "contract": solo se puede descartar (rechazar)
  "itemCount": 1,
  "codes": ["101"],             // hasta 50
  "findings": [{ "rule": "stops_drop", "detail": "ida: de 76 a 40 paraderos", "routes": 1 }],
  "decision": { "by": "email", "reason": "texto", "at": "ISO" }  // solo en decididos
}
```

### `serving/quarantine/<caseId>.json` (detalle de un caso pendiente)

```jsonc
{
  "id": "route-101",
  "revision": "a1b2c3d4e5f6",
  "items": [ // hasta 5 ejemplos
    { "code": "101", "findings": [{ "rule": "...", "detail": "..." }], "before": Snapshot | null, "after": Snapshot | null }
  ]
}
// Snapshot
{
  "operator": "nombre" | null,
  "directions": [
    { "direction": "ida" | "regreso", "destination": "..." | null,
      "stops": [{ "code": "PB1" | null, "name": "..." | null, "lat": -33.4 | null, "lon": -70.6 | null }],
      "path": [[lon, lat]],
      "schedules": [{ "dayType": "Sábado", "start": "05:30", "end": "23:30" }] }
  ]
}
```

En `contract` el detalle puede traer `before`/`after` en `null`.

### `serving/loads.json` (puede no existir)

```jsonc
{ "updatedAt": "ISO",
  "loads": [ // últimas 50, más reciente primero
    { "id": "uuid", "type": "routes" | "full" | "reprocess", "codes": ["101"], "reason": "texto",
      "actor": "email", "requestedAt": "ISO", "runId": "uuid" | null } ] }
```

### `serving/runs.json` (campos nuevos, opcionales en corridas antiguas)

- `scope`: `"full"` o `"partial"`. La frescura de los datos solo se calcula con corridas `full`.
- `stats.published` y `stats.held`: recorridos publicados y retenidos.

## Lambda operador

Peticiones:

```jsonc
{ "action": "status" }
{ "action": "load", "type": "routes", "codes": ["101"], "reason": "texto", "actor": "email" }  // 1 a 20 códigos
{ "action": "load", "type": "full", "reason": "texto", "actor": "email" }        // una cada 12 h
{ "action": "load", "type": "reprocess", "reason": "texto", "actor": "email" }   // sin consultar red.cl
{ "action": "decide", "caseId": "route-101", "revision": "a1b2c3d4e5f6", "decision": "approve" | "reject", "reason": "texto", "actor": "email" }
```

Respuestas:

```jsonc
{ "ok": true, "busy": false, "nextFullAt": "ISO" | null }          // status
{ "ok": true, "loadId": "uuid", "runId": "uuid" | null }           // load
{ "ok": true, "published": 1, "rebuildStarted": true }             // decide
{ "ok": false, "code": "busy" | "cooldown" | "conflict" | "not_found" | "invalid", "message": "en español" }
```

`reason`: 5 a 500 caracteres. `busy`: hay una carga en curso; tampoco se puede decidir entonces.
Un error de la propia Lambda (`FunctionError`) significa resultado desconocido: decirlo así.
