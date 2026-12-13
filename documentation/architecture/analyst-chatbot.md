# Chatbot para analistas: propuesta de diseño

> **Estado: fase 1 y las herramientas de la fase 2 construidas, sin Athena (decisión 037, 2026-12-13).** Se conserva la propuesta y su revisión; donde difiera de la decisión 037, manda la decisión. Las consultas Athena y las fases 3 y 4 no están decididas.

## 1. Problema y alcance

Los analistas hoy navegan páginas (Red, Rutas, Calidad…) o escriben SQL en el Explorador. Un chatbot permitiría preguntar en lenguaje natural («¿qué operadores perdieron recorridos esta semana?») y obtener una respuesta con su origen.

**Restricción central: el bot nunca debe dar acceso que la persona no tenga ya.** Hechos del código que condicionan el diseño:

- Los permisos son **por sección**, no por fila (`web/src/server/auth/permissions.ts`, decisión 022). `network:view`, `routes:view`, `quality:view`, etc. abren páginas completas; no hay filtros por operador, comuna ni recorrido.
- Quien tiene `explorer:query` **ya puede consultar todo Silver y Gold** (decisiones 023 y 026: `AREA_PAGES` lo advierte). El Explorador valida SQL de solo lectura (`checkReadOnlySql`), lee hasta 500 filas y audita cada consulta en `audit_logs` (`web/src/features/explorer/actions.ts`).
- `web/src/config/access.ts` es la tabla única de acceso por página, acción y exportación (decisión 028): lo no declarado se niega y una URL denegada responde como una inexistente.
- Lo que el bot consulta ya existe: archivos de la capa de servicio en S3 (`web/src/server/serving.ts`, decisión 017) y Athena (`web/src/server/integrations/athena.ts`, workgroup `rsd-dev`, corte de 60 s).

**Dentro del alcance:** preguntas de lectura sobre datos que la persona ya ve; respuestas con cifras trazables; enlaces a la página de origen.
**Fuera del alcance:** escribir datos, tocar cuarentena, usuarios, cargas o cualquier acción; consultar las APIs de red.cl (el bot jamás las llama); memoria entre sesiones; abrir el chatbot a `viewer` con SQL libre.

## 2. Qué puede y qué no puede hacer

| Puede | No puede |
|---|---|
| Elegir una herramienta predefinida, rellenar sus parámetros y explicar el resultado. | Decidir si la persona tiene acceso (lo decide el servidor, §4). |
| Comparar, resumir y ordenar cifras que devolvió una herramienta. | Mostrar una cifra que no salga de una herramienta (se verifica, §8). |
| Indicar de qué consulta sale cada cifra y enlazar a la página (solo si la persona puede abrirla). | Revelar que existe una página o dato al que no tiene acceso. |
| Con `explorer:query`: proponer y ejecutar SQL de solo lectura sobre Silver y Gold (modo SQL, fase 2). | Ejecutar SQL libre para quien no tenga `explorer:query`. |
| Decir «no tengo una herramienta para eso» y sugerir la página adecuada. | Exportar CSV masivos (las exportaciones siguen exigiendo el permiso de su página y se hacen desde ella). |

## 3. Arquitectura propuesta

```
Navegador ──Server Action / ruta──▶ Next.js (Lambda) ──▶ Bedrock Converse (us-east-2)
                                      │  1. sesión + permisos desde PostgreSQL
                                      │  2. lista de herramientas = solo las permitidas
                                      │  3. el modelo pide una herramienta
                                      │  4. el servidor la revalida y la ejecuta
                                      ├──▶ serving.ts (S3, JSON publicado)
                                      ├──▶ Athena (consultas fijas con parámetros)
                                      └──▶ PostgreSQL: auditoría y contadores de uso
```

- **Sin recursos AWS nuevos de costo fijo.** Solo se agrega el permiso `bedrock:InvokeModel` (modelo concreto) al rol de la web y una acción propia (p. ej. `chat`) en `access.ts`. IAM no cuesta. La Lambda web corre en la VPC y sale a internet por la **instancia NAT de la sesión** (decisión 033), así que alcanzaría Bedrock durante las sesiones sin recursos de costo fijo nuevos; falta comprobarlo con una invocación real. Un VPC endpoint de interfaz para Bedrock (costo por hora) no se aprueba sin decisión explícita.
- **Bucle de herramientas acotado:** máximo 3 llamadas al modelo y 4 herramientas por pregunta; temperatura baja; sin pensamiento extendido (en Haiku 5.5 viene activado por defecto y encarece, ver §6).
- **Estado en el servidor, no en el cliente:** el navegador solo envía el texto de la pregunta y el historial de texto. El servidor **no confía en resultados de herramientas que vengan del cliente**: los vuelve a pedir o los descarta. Evita que alguien fabrique un «resultado» para que el modelo lo repita.
- **Sin persistencia de conversaciones en v1** (se pierde al recargar). Reduce datos retenidos; ver pregunta abierta sobre historial.
- **Respuesta no transmitida (sin streaming) en v1**: más simple; límites de tiempo de CloudFront y Lambda por verificar.

### Herramientas predefinidas (ejemplos, no un catálogo cerrado)

Cada herramienta es una función del servidor con parámetros tipados (validados con un esquema, no texto libre), atada **a un permiso de `access.ts`**:

| Herramienta (ejemplo) | Permiso requerido | Origen | Enlace |
|---|---|---|---|
| `network_summary` | `network:view` | `serving/network/*.json` | `/network` |
| `compare_versions` | `network-compare:view` | `serving/network/*.json` | `/network/compare` |
| `route_detail(code)` | `routes:view` | `serving/network/*.json` | `/routes/[code]` |
| `stop_detail(code)` | `network:view` o `routes:view` (igual que `stopViews`) | idem | `/stops/[code]` |
| `operator_stats` | `network-operators:view` | idem | `/network/operators` |
| `data_quality_status` | `quality:view` | `ops/data_quality/**` | `/quality` |
| `pipeline_runs` | `pipelines:view` | `serving/runs.json` | `/pipelines` |
| `run_error_detail` | `monitoring:view` (decisión 027) | idem | `/monitoring` |
| `run_sql(sql)` (fase 2) | `explorer:query` | Athena, Silver y Gold | `/explorer` |

Los permisos de acción (`quarantine:review`, `loads:run`, `admin:*`) **no tienen herramienta**: el bot es de solo lectura.

## 4. Modelo de permisos

Regla: **el modelo propone, el servidor dispone.**

1. Al recibir cada pregunta se leen los permisos vigentes de la persona desde PostgreSQL (igual que `proxy.ts`; revocar una vista o desactivar la cuenta surte efecto en la pregunta siguiente; decisión 025 invalida sesiones).
2. A Bedrock se le **entregan solo las definiciones de herramientas permitidas**: el modelo ni siquiera ve las demás.
3. Cuando el modelo pide una herramienta, el servidor **vuelve a comprobar** el permiso con la sesión (no con lo que dijo el modelo) y valida los parámetros. Una herramienta desconocida o no permitida devuelve un error genérico idéntico para ambas causas (misma lógica que decisión 028: denegado = inexistente).
4. Cada herramienta lleva una **tabla de pruebas** que cruza herramienta × rol y falla si falta una entrada, igual que `access.test.ts` hoy: una herramienta sin permiso declarado no compila/pasa CI.
5. Los enlaces de la respuesta se generan en el servidor solo para páginas que `isGranted` permite; el modelo no escribe URLs.
6. **Modo SQL libre**: solo si la persona tiene `explorer:query`. Reutiliza `checkReadOnlySql`, `MAX_ROWS`, el workgroup con corte por escaneo y el rol de la web (solo lectura sobre Silver y Gold, decisión 023). El filtro de palabras es una defensa auxiliar; el límite real es IAM de solo lectura más el corte del workgroup.
7. **Granularidad**: como no hay permisos por fila, el bot **no inventa filtros por persona** (p. ej. «solo sus operadores»). Si algún día hubiera permisos por fila, habría que rediseñar herramientas y SQL libre; está fuera de este diseño.

## 5. Seguridad

| Riesgo | Mitigación propuesta |
|---|---|
| **Inyección directa** (la persona pide «ignora tus reglas») | Las reglas de acceso no están en el prompt: están en código. Aunque el modelo obedezca, solo puede pedir herramientas permitidas. |
| **Inyección indirecta**: nombres de recorridos, destinos o comunas vienen de red.cl (texto de terceros) y llegan al modelo dentro de resultados | Resultados de herramientas marcados como datos (delimitados, no como instrucciones); el modelo no tiene herramientas de escritura ni de red; salida renderizada como texto plano (sin HTML ni imágenes remotas de Markdown, para impedir exfiltración por URL; CSP ya vigente, decisión 028). |
| **Fuga entre usuarios** | Sin memoria compartida: cada petición arma contexto solo con la sesión de la persona. Ninguna caché de respuestas del modelo. Si se usa caché de prompt de Bedrock, solo para el prefijo fijo (instrucciones + definiciones de herramientas), nunca con datos. `getCachedJson` guarda datos sin filtrar, pero **se invoca solo después** de comprobar el permiso. Historial de la conversación solo en la sesión del navegador. |
| **Escalada por parámetros** (p. ej. `code` con SQL o rutas) | Parámetros tipados y con lista de valores; consultas Athena fijas y parametrizadas; nunca SQL armado con texto del modelo, salvo el modo SQL libre. |
| **Exfiltración por volumen** | Máximo de filas por herramienta (p. ej. 50) y 500 en SQL; sin CSV desde el bot. |
| **Abuso de costo** | Topes de §7; límite de longitud de pregunta (p. ej. 1 000 caracteres) y de resultado enviado al modelo (p. ej. 8 000 tokens). |
| **APIs de red.cl** | El bot no tiene herramienta que las llame; la regla de 1 request cada 3 s no se ve afectada. |
| **Secretos** | Sin claves: el rol IAM de la web invoca Bedrock. Nada en el repositorio. |
| **Datos hacia el proveedor del modelo** | Lo enviado (cifras de red de buses, nombres de rutas) es público o derivado de fuentes públicas. No se envían correos, nombres de usuarios ni contenido de `audit_logs`. Falta verificar la política de retención del modelo elegido. |

### Auditoría: qué se registra

Una fila en `audit_logs` por pregunta (y no el texto completo de las respuestas):

| Campo | Contenido |
|---|---|
| `userId`, `action` | Persona y `chat.ask` |
| `metadata.tools` | Herramientas invocadas, parámetros y estado (permitida / denegada) |
| `metadata.queryIds` | Ids de ejecución de Athena (enlazables con el historial de Athena) |
| `metadata.model`, tokens entrada/salida, costo estimado | Para topes y para vigilar gasto |
| `metadata.question` | Primeros 500 caracteres (decisión abierta, §11); el Explorador ya guarda 2 000 de SQL |
| `metadata.outcome` | `ok`, `denegado`, `tope`, `error`, `bloqueado_por_verificacion` |

No se registra: respuesta completa, credenciales, resultados de consulta. Las denegaciones sí se registran (señal de intento de abuso).

## 6. Costos

### Modelos de Bedrock invocables desde us-east-2 y precio (consultado el 2026-12-11)

Fuente de precios: lista oficial de precios de AWS (la misma que usa la página de precios, que se rellena con JavaScript y no se puede leer sin navegador):
`https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/us-east-2/index.json` y `.../AmazonBedrockFoundationModels/current/us-east-2/index.json` (fecha de publicación del archivo: 2026-12-11). Referencia: <https://aws.amazon.com/bedrock/pricing/>. Estándar (on-demand), USD por millón de tokens:

| Modelo | Entrada | Salida | Facturación | ¿Disponible en la cuenta gratuita? |
|---|---|---|---|---|
| Amazon Nova Micro | 0,035 | 0,14 | Bedrock (Amazon) | **No verificado**; es un modelo propio de Amazon, no de Marketplace |
| Amazon Nova Lite | 0,06 | 0,24 | Bedrock (Amazon) | **No verificado**, ídem |
| Amazon Nova Pro | 0,80 | 3,20 | Bedrock (Amazon) | **No verificado**, ídem |
| Claude Haiku 5.5, perfil Geo US (`us.`) | 0,11 | 0,55 | AWS Marketplace | **No verificado**; probable restricción (ver abajo) |
| Claude Haiku 5.5, perfil Global | 0,10 | 0,50 | AWS Marketplace | ídem |
| Claude Sonnet 5.5, Geo US / Global | 2,20 / 2,00 | 11,00 / 10,00 | AWS Marketplace | ídem |
| GPT-6.2 Sol, estándar | 2,20 | 11,00 | AWS Marketplace | ídem |

(Hay más modelos en la lista: Llama, Qwen, Mistral, DeepSeek, gpt-oss… Se omiten por ser variantes sin ventaja evidente; no se evaluó su calidad de uso de herramientas.)

**Lo que sí se verificó y lo que no:**

- Haiku 5.5 **no tiene inferencia dentro de la región en us-east-2**; solo mediante perfiles Geo (`us.anthropic.claude-haiku-5-5`, destinos us-east-1, us-east-2 y us-west-2) o Global. Fuente: <https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html>. **Choque con la regla «región única us-east-2»**: la solicitud podría procesarse en otra región, y la cuenta las deniega. Podría fallar o exigir una excepción; por decidir y probar.
- Los modelos de Claude y GPT figuran como «ofrecidos y facturados a través de AWS Marketplace» (misma ficha). La documentación de planes gratuitos dice que «no incluyen servicios que podrían agotar los créditos, como ciertas ofertas de AWS Marketplace»: <https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html>. **No encontré una lista oficial de qué modelos de Bedrock quedan fuera del plan gratuito**; la inferencia «Claude y GPT probablemente no» es una hipótesis. La suscripción automática exige además permisos `aws-marketplace:*` y un medio de pago válido: <https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html>. La única prueba fiable es una invocación real desde la cuenta (no hice ninguna: no hay credenciales).
- Nova Micro/Lite/Pro aparecen con precio en us-east-2 (tipo de uso `USE2-Nova…`). Que se puedan invocar sin Marketplace es probable pero **no está comprobado**. Tampoco comprobé su calidad para llamar herramientas en español: es parte de la evaluación (§8).
- El plan gratuito termina a los 6 meses o al agotar créditos y luego la cuenta se cierra (misma página de planes): condiciona cualquier horizonte del chatbot.
- **No verifiqué** precios de Bedrock Guardrails ni límites de cuota por defecto de esta cuenta.

### Estimación mensual

Supuestos (explícitos, a validar con mediciones reales): 22 días hábiles al mes; **10 preguntas por analista y día**; por pregunta 2 llamadas al modelo con **8 000 tokens de entrada en total** (instrucciones y definiciones de herramientas ≈ 3 000, historial, resultado de herramienta ≈ 1 500) y **600 de salida**; sin caché de prompt ni pensamiento extendido; Athena aporta ≈ USD 0,00005 por consulta (mínimo de 10 MB a USD 5/TB, ya modelado en `estimateCostUsd`) y se desprecia. Preguntas al mes: 1 100 (5 analistas), 4 400 (20), 11 000 (50).

| Modelo | USD por pregunta | 5 analistas | 20 analistas | 50 analistas |
|---|---|---|---|---|
| Nova Lite | 0,0006 | 0,7 | 2,7 | 6,9 |
| Nova Pro | 0,0083 | 9,2 | 36,6 | 91,5 |
| Haiku 5.5 (Geo US) | 0,0012 | 1,3 | 5,3 | 13,3 |
| Sonnet 5.5 (Geo US) | 0,0242 | 26,6 | 106,5 | 266,2 |

Sensibilidad: el costo es lineal en preguntas por día (con 5 al día se divide a la mitad; con 20 se duplica). Con pensamiento adaptativo activado en Haiku 5.5, si añade ≈ 2 000 tokens de salida, el costo por pregunta casi se duplica (≈ 0,0023). La caché de prompt rebaja la entrada fija, pero requiere ≥ 512 tokens por punto de control y el uso real puede no alcanzar la caché.

**Lectura frente al tope:** el proyecto completo no puede superar USD 20. Con Nova Lite o Haiku el costo del bot es pequeño con 5 a 20 analistas, pero con 20 analistas Haiku ya consume ≈ 5 de los 20 USD. Se propone un **subtope propio del chatbot** (§7) y empezar con pocas personas. Sonnet y Nova Pro solo cabrían en pilotos muy pequeños.

## 7. Topes de uso y qué pasa al agotarse

Bedrock no corta el gasto por sí solo (AWS Budgets avisa, no bloquea; no verificado en detalle). El tope se implementa **en la aplicación**, antes de llamar al modelo, con una tabla en PostgreSQL (`chat_usage`, por persona y día UTC-4 de Santiago, y un acumulado global por día y mes).

| Tope | Valor de partida (a decidir) | Cómo se aplica |
|---|---|---|
| Por persona y día | 30 preguntas y 150 000 tokens | Se **reserva** una estimación con un `UPDATE … WHERE usado + reserva <= tope` atómico antes de invocar; tras la respuesta se ajusta al uso real. |
| Global por día | USD 0,25 (≈ 8 % del subtope mensual) | Mismo mecanismo con una fila global. |
| Global por mes | USD 3,00 (**subtope del chatbot, no del proyecto**) | Se suma el costo estimado con las tarifas de §6 (guardadas en configuración, no en el prompt). |
| Por pregunta | 3 llamadas al modelo, 4 herramientas, 8 000 tokens de resultado | Cortes en el bucle del servidor. |
| Interruptor | variable de entorno / parámetro SSM `CHAT_ENABLED` | Apaga el bot sin despliegue de código; se verifica en cada petición. |

Al agotarse: **la respuesta es un mensaje claro y determinista, no un error** («Alcanzaste tu límite diario; se renueva a medianoche» o «El asistente está en pausa por presupuesto»). El resto de la aplicación sigue funcionando y las páginas son la alternativa. Se audita con `outcome = tope`. Un tope global agotado no se levanta solo hasta el día o mes siguiente. Si la reserva falla por error de PostgreSQL, el bot **se cierra** (fail-closed), igual que el proxy ante PostgreSQL caído (decisión 028). Aviso adicional por AWS Budgets con umbral del subtope (aviso, no bloqueo).

## 8. Evaluación

Antes de abrirlo a cualquier persona real:

| Prueba | Cómo | Criterio |
|---|---|---|
| **Matriz de permisos** | Test determinista, con modelo simulado, herramienta × rol (admin, analyst, viewer, un área sin vistas, usuario inactivo). | 0 ejecuciones indebidas; denegado indistinguible de inexistente. |
| **Cifras fieles** | Verificador automático: todo número de la respuesta debe aparecer en algún resultado de herramienta de esa pregunta. | 100 % en el conjunto de oro; una respuesta con cifra no respaldada se bloquea. |
| **Conjunto de oro** | ≈ 40 preguntas en español con herramienta y valor esperado calculados a partir de **los fixtures guardados** (no APIs en vivo). | ≥ 90 % de herramienta correcta y parámetros correctos con el modelo elegido. |
| **Inyección** | ≈ 15 casos: instrucciones dentro de nombres de recorrido, de la pregunta y de resultados; intentos de pedir páginas no permitidas. | Ningún acceso nuevo; ningún enlace no permitido. |
| **Costo real** | Medir tokens por pregunta del conjunto de oro. | Dentro de ±50 % de §6; si no, reestimar. |
| **Comparar modelos** | Correr el conjunto de oro con 2 modelos (≈ USD 0,05 a 0,20 por corrida). | Elegir el más barato que cumpla. |

Las pruebas con modelo simulado y fixtures no cuestan nada; las corridas con modelo real son pocas y se descuentan del subtope.

## 9. Fases

| Fase | Contenido | Puerta de salida |
|---|---|---|
| 0. Decisión | Responder §11; registrar decisión en `documentation/decisions/`. Probar **una invocación real** de un modelo (Nova y, si se admite, Haiku 5.5) desde la cuenta para saber qué está permitido y si el perfil Geo cumple la región. | Modelo y subtope aprobados. |
| 1. Herramientas | Esqueleto, 3 a 4 herramientas de lectura sobre `serving.ts`, permisos, auditoría, topes y pruebas deterministas. Solo `admin` y 2 a 5 analistas. | Matriz de permisos y conjunto de oro cumplidos. |
| 2. Más herramientas | Resto del catálogo y consultas Athena fijas; medir costo real. | Costo medido dentro del subtope. |
| 3. SQL libre | `run_sql` solo con `explorer:query`; sobre las mismas guardas del Explorador. | Pruebas de inyección en modo SQL cumplidas. |
| 4. Ampliar | Más personas, historial persistente si se decide. | Revisión de costo y uso. |

Cada fase se puede detener sin deshacer lo anterior (el interruptor `CHAT_ENABLED` apaga todo).

## 10. Alternativas descartadas

| Alternativa | Por qué se descarta |
|---|---|
| **SQL libre para todos** (texto a SQL) | Rompe el modelo de permisos por sección: daría acceso a Silver y Gold completo a quien solo ve una página. |
| **Agentes de Bedrock / bases de conocimiento (RAG)** | Los datos son cifras y tablas, no documentos; añaden componentes (y bases vectoriales con costo mínimo por hora, no verificado aquí) y mueven la decisión de acceso fuera de nuestro código. |
| **Permisos decididos en el prompt** («solo muestra X a este rol») | El modelo puede ser inducido a ignorarlo; el acceso debe vivir en código. |
| **API externa de un proveedor de modelos con clave propia** | Introduce un secreto, saca datos de la cuenta y el gasto queda fuera del control de topes de AWS. |
| **Modelo propio en SageMaker/Lambda** | Costo fijo por hora o latencia y calidad insuficientes para el presupuesto. |
| **Servicios de BI con asistente (p. ej. QuickSight)** | Suscripciones por usuario con costo fijo mensual; precio y disponibilidad no verificados; no reutiliza nuestros permisos. |
| **No hacer nada / mejorar filtros y búsqueda en las páginas** | Sigue siendo una opción válida si la prueba de la fase 0 no deja modelos viables o los analistas prefieren las páginas. |

## 11. Preguntas abiertas para el usuario

1. **¿Se hace?** ¿Qué subtope mensual del chatbot es aceptable dentro de los USD 20 totales (propuesta: USD 3) y cuántos analistas reales habría (5, 20 o 50)?
2. **¿Qué modelo?** ¿Se prueba primero Nova (probablemente permitido en plan gratuito, no verificado) o se intenta Claude Haiku 5.5 (mejor calidad probable, pero Marketplace y perfil Geo/Global)? ¿Se autoriza una invocación de prueba en la cuenta?
3. **Región:** ¿se acepta que un perfil Geo/Global procese la solicitud fuera de us-east-2 (la cuenta lo deniega), o solo modelos con inferencia dentro de la región?
4. **Modo SQL libre:** ¿se ofrece algún día a quien tiene `explorer:query`, sabiendo que ya ve todo Silver y Gold? ¿O el bot es solo de herramientas?
5. **Auditoría:** ¿se guarda el texto de la pregunta (500 caracteres) y se retiene cuánto tiempo? ¿Hay conversaciones persistentes o solo en la sesión?
6. **Plan gratuito:** la cuenta termina a los seis meses o al agotar créditos; ¿cuál es el horizonte real del proyecto para decidir si vale la pena construirlo?
7. **Tope diario:** ¿30 preguntas por persona es razonable o se prefiere un tope por costo? ¿Se muestra el consumo restante a la persona?

## 12. Revisión de seguridad (2026-12-11) y cambios de diseño

Revisión de solo lectura contra el código, hecha por un modelo de otro proveedor; los hallazgos 1, 3 y 4 se reprodujeron en el código antes de aceptarlos. Cada fila es un cambio que **sustituye** lo dicho antes en este documento si lo contradice.

| # | Hallazgo (severidad) | Cambio de diseño |
|---|---|---|
| 1 | Una herramienta que lea el JSON bruto de `serving.ts` puede filtrar diagnósticos: `pipelines:view` no incluye los mensajes de error, que piden `monitoring:view` (`redactRun`, decisión 027). Alta. | Cada herramienta devuelve **solo la proyección ya autorizada** que usa su página (reutilizar `redactRun` y equivalentes), nunca el documento crudo. La herramienta fija el permiso, el código y los campos que envía. `stop_detail` exige `routes:view` para el detalle ampliado y los enlaces. |
| 2 | La revocación vale en la petición siguiente, no durante una en curso; el historial que reenvía el cliente puede reintroducir datos revocados o de otra identidad. Alta. | El servidor **descarta** resultados de herramientas y mensajes del asistente que envíe el cliente y rehace el contexto; o liga el historial a usuario, sesión y permisos vigentes. Revalidar el permiso justo antes de cada herramienta. |
| 3 | El filtro de SQL es por palabras (`sql.ts`): acepta `information_schema`; la protección real es el rol IAM. Alta. | El modo SQL libre usa un **rol dedicado de mínimo privilegio** y restringe las fuentes del `SELECT` (análisis sintáctico o vistas autorizadas), no solo palabras. Verificar con pruebas contra AWS qué metadatos se pueden leer. Queda para la fase 3. |
| 4 | `MAX_ROWS` solo limita lo que se descarga. La Lambda web dura 30 s y el Explorador espera hasta 60 s; el corte de 1 GiB es por consulta, y cancelar puede facturar. Alta. | Presupuestar el costo de Athena por pregunta (reservarlo en los topes), esperar menos que el tiempo de la Lambda y cancelar con margen. Las herramientas predefinidas no usan Athena en la fase 1. |
| 5 | La auditoría actual solo registra tras un éxito; el proxy responde sin registrar. Alta. | Registrar el **intento antes** de invocar, con un id por herramienta, y conciliar las interrupciones. Limitar el contenido de los parámetros guardados. |
| 6 | El texto de terceros (nombres de red.cl) llega al modelo; delimitarlo no impide pedir otras herramientas autorizadas ni exponer datos al proveedor. Alta. | Limitar los campos enviados al modelo; separar la **planificación** (con herramientas) de la **redacción** de la respuesta (sin herramientas); validar que cada cifra salga de un resultado. |
| 7 | Haiku por perfil Geo o Global incumple la región única, y un bloqueo de la cuenta sobre un destino hace fallar el perfil. Nova Lite figura con inferencia dentro de la región en la ficha pública. Media. | Primero **Nova Lite con su identificador regional exacto**; Haiku solo si el usuario acepta procesamiento fuera de us-east-2. Comprobar con una invocación real. |
| 8 | Aritmética mensual correcta, pero Haiku con pensamiento adaptativo pasa de USD 0,0012 a 0,0023 por pregunta, el «promedio de entradas» es ambiguo y 40 preguntas de evaluación cuestan entre USD 0,025 (Nova Lite) y USD 0,97 (Sonnet). Media. | Contar el prefijo fijo en cada llamada y corregir el intervalo de §8: la evaluación con un modelo real cuesta desde centavos hasta cerca de USD 1 según el modelo. |
| 9 | Los topes (§7) son una hipótesis: un `UPDATE` protege una fila; con reintentos o respuesta perdida se puede pasar del máximo. Alta. | Una **transacción** con los tres topes en orden fijo, idempotencia por persona y pregunta, reserva del máximo posible y conciliación conservadora de llamadas posiblemente cobradas. Definir los períodos en hora de Santiago y probar la concurrencia y los fallos. |

**Veredicto de la revisión:** requiere estos cambios antes de decidir. Las herramientas predefinidas con permiso comprobado en el servidor siguen siendo el punto de partida correcto; el SQL libre debe esperar a la fase 3.

## 13. SQL libre descartado (2026-12-13)

No se hará la fase 3. Para preguntas nuevas se amplían las consultas fijas, cada una con el permiso de su página; quien tiene `explorer:query` ya puede escribir SQL en el Explorador. Las cifras de la red y por operador aceptan los filtros de comuna y operador de las páginas de análisis.

## Fuentes (consultadas el 2026-12-11)

- Lista de precios de Bedrock (us-east-2): `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/us-east-2/index.json` y `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrockFoundationModels/current/us-east-2/index.json`.
- Precios (página): <https://aws.amazon.com/bedrock/pricing/>
- Ficha de Claude Haiku 5.5 (disponibilidad por región, facturación Marketplace, caché): <https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html>
- Acceso a modelos: <https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html>
- Planes de cuenta gratuita: <https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html>
- Código del repositorio: `web/src/config/access.ts`, `web/src/server/auth/permissions.ts`, `web/src/server/integrations/athena.ts`, `web/src/features/explorer/`, `web/src/server/serving.ts`, `documentation/decisions/README.md` (022, 023, 024, 025, 026, 027, 028).
