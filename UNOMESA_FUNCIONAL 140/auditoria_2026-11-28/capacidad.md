> Actualización: ya se recibió el diagnóstico actual de225funciones completas. Consultar INFORME.md y diagnostico_actual/. SQL74 fue revisado y ahora protege también los helpers de planes. Los valores de topes de registros por plan se comprobarán con el nuevo preflight. Las limitaciones históricas que siguen abajo describen la auditoría anterior.

# UnoMesa — auditoría de capacidad y escala

Fecha: 28 de noviembre de 2026. Código revisado: `current/UNOMESA_FUNCIONAL` (versión 228 entregada). Esta parte evalúa capacidad; las pruebas de aislamiento se documentan por separado. No hubo conexión, escrituras, borrados ni carga de prueba sobre producción.

## Conclusión

El diseño de tablas compartidas con `restaurant_id`, claves UUID e índices por negocio puede almacenar millones de registros. El motor no impone un máximo bajo de negocios o reservas. Eso no acredita que el proyecto contratado atienda miles de negocios activos al mismo tiempo: capacidad de almacenamiento, concurrencia, consultas, servicios externos y cuotas son dimensiones distintas.

El código ya incorpora paginación, índices compuestos, límites por operación, colas con reintentos, transacciones y bloqueo por negocio. Los puntos que hoy limitan la expansión son: reportes que descargan como máximo 10,000 filas de origen para consolidar en el dispositivo; consultas repetidas por cada dispositivo; paginación profunda con OFFSET; capacidad fija de algunos trabajos programados; y crecimiento del historial de auditoría/deshacer. Marcelo confirmó Vercel Pro y Supabase Pro con cómputo Micro. Los ajustes efectivos, el consumo y una prueba de carga en staging siguen siendo necesarios para emitir una cifra de usuarios simultáneos o peticiones por segundo; los nombres de los planes no exigen cambiar código por sí solos.

## Evidencia y alcance

- Código TypeScript/SQL local: rutas, lecturas, cron, restricciones de plano y horarios, paginación e índices.
- Snapshot histórico de producción: `historical/production_snapshot_2026-10-29.json`, generado el 29/10/2026 a las 18:24 UTC. Contiene 58 tablas y 183 índices; demuestra su existencia entonces, no que el despliegue de hoy sea idéntico.
- A esa fecha: base de 32,509,075 bytes (31.00 MiB), PostgreSQL 17.6 y `max_connections=60`. La bandera `transaction_read_only=on` describe el contexto de la extracción y no se interpreta como indisponibilidad de la base.
- Benchmark local reproducible con 1,100,000 filas inventadas en PostgreSQL PGlite 18.3. No contiene datos reales ni mide Supabase, Vercel, RLS, red o usuarios concurrentes.
- Documentación oficial consultada el 28/11/2026; URLs al final.

## Hallazgos de capacidad que requieren planificación

| Prioridad | Evidencia | Consecuencia | Acción propuesta |
|---|---|---|---|
| Alta para crecer | `components/reports-enhanced.tsx:56`, `lib/report-data.ts:43,193`, `lib/export-limits.ts:2` | La vista consolidada consume todas las filas de origen y se bloquea sobre 10,000 filas o 20 MiB. Un negocio con más de 10,000 reservas en el período no obtiene el resumen completo de ese período. No es límite de almacenamiento. | RPC de agregaciones en PostgreSQL por negocio/período y respuesta pequeña; exportaciones grandes como trabajos con paginación/descarga. Mantener advertencia ante truncamiento. |
| Alta para concurrencia | `components/floor-plan.tsx:169`, `components/use-public-request-count.ts:23`, `components/mfa-settings.tsx:123,136,197` | Cada dispositivo añade lecturas periódicas, más verificaciones de sesión. La demanda crece aunque no cree reservas. | Medir peticiones reales por sesión; aprovechar invalidaciones Realtime, compartir/coalescer lecturas, espaciar consultas sin cambios y conservar verificaciones de seguridad. |
| Alta para concurrencia | `lib/restaurant-sync.ts:64` y límites oficiales Realtime | Una conexión Realtime por dispositivo activo; el número de negocios no equivale al número de conexiones. | Revisar límite real del proyecto y alertas de conexiones/mensajes. Ensayar desconexión y fallback sin saturación. |
| Media | `components/reservations-enhanced.tsx:198`, `lib/numbered-pagination.ts:66`, `lib/quote-data.ts:228` | Las listas numeradas conservan OFFSET y conteo exacto. Páginas lejanas cuestan más aunque existan índices. | Mantener filtros de fecha útiles; usar cursor para recorridos grandes y medir si se necesita navegar directamente a una página arbitraria. |
| Media | `lib/store-reconcile-worker.ts:4,21,47` y `vercel.json` | 100 compras por ejecución cada 5 min, hasta 4 workers, revalidación cada 6 h. Techo ideal 7,200 revisiones/6 h, inferior con latencia/fallos y reparto desigual entre tiendas. | Medir edad máxima de pendientes; escalar workers/cadencia con límites del proveedor, claim/idempotencia y deadline. Webhooks siguen siendo otra vía, por lo que esto mide solo reconciliación periódica. |
| Media | `app/api/billing/reminders/route.ts:28`, `lib/branch-server.ts:24`, `app/api/branches/worker/route.ts:10` | Recordatorios: hasta 20/5 min = 240/h ideal. Copia: hasta 8 rondas ×10 jobs ×100 filas por minuto = 8,000 filas/min ideal cuando cada paso es copia; límite de 35 s y otros pasos reducen el máximo. | Alertas de retraso de cola, distribución por negocio y reintentos; verificar tasa real antes de grandes importaciones simultáneas. |
| Media | `72_DESHACER_HORARIOS.sql:3,6` | Cada acción guarda request, antes/después y versiones. Se conserva mientras exista la sucursal; no se encontró poda temporal de recibos. El registro de versiones también crece con cada casilla distinta utilizada. | Proyectar almacenamiento de historial aparte de reservas; estudiar compresión/archivo conservando recuperación e idempotencia. No borrar historia ni cambiar retención automáticamente. |
| Media para recintos grandes | `61_RESERVAS_VARIAS_AREAS.sql:505,573` | El plano es un JSON por negocio, con 20 áreas, 200 mesas, 200,000 bytes y bloqueo de su fila. La lectura rechaza más de 2,000 reservas entre día anterior, seleccionado y siguiente. | Verificar si esos límites cubren los negocios objetivo. Para casos mayores: paginar datos por área/ventana, estudiar normalización de mesas y reducir contención; no simplemente aumentar todos los límites. |

La numeración de líneas corresponde al código inspeccionado antes de otras correcciones de la auditoría.

## Límites explícitos de la aplicación

| Recurso/operación | Límite encontrado | Alcance |
|---|---|---|
| Registros almacenados globalmente | No se encontró un tope global de reservas/clientes en las fuentes revisadas | Depende de infraestructura y consultas; no significa ilimitado |
| Lectura para consolidación de reportes | 10,000 filas de origen y 20 MiB | Por consulta/período, no por cuenta almacenada |
| Rango de reportes operativos/seguimiento | Hasta 366 días | `lib/report-data.ts:27` |
| Exportación de navegador / impresión | 10,000 filas y 20 MiB / 2,000 filas | `lib/export-limits.ts` |
| Importación de clientes | 5,000 filas por archivo; lotes de 500 | `lib/client-import.ts` |
| Lectura de horarios | 10,000 filas / 20 MiB, páginas de 500 | `lib/schedule-range.ts:20` |
| Acción de horarios/deshacer | 5,000 casillas y JSON de cambios ≤8 MiB | SQL72; llamada RPC directa a Supabase, no Vercel |
| Selección de casillas en calendario | 500 | Límite de interacción existente, distinto al máximo de acción |
| Plano | 20 áreas, 200 mesas y JSON ≤200,000 bytes | Validados también por SQL61 |
| Niveles del plano | 10 en la interfaz | `components/restaurant-overview.tsx:81`; SQL61 no valida explícitamente cantidad/tipo de `levels`, aunque limita bytes del documento |
| Lectura del plano | Hasta 2,000 reservas sin borrado entre fecha−1 y fecha+1 | SQL61 incluye los tres días, no solo la fecha seleccionada |
| Mesas por asignación | 200 | SQL61 |
| Capacidad por mesa | 1–100 personas | SQL61 |
| Sucursales por cuenta facturada | Hasta 10,000 en las restricciones de entitlement | SQL56; no equivale a rendimiento probado ni al plan adquirido |
| Archivos de página pública | 3 MiB/archivo, 30 archivos y 20 MiB por restaurante | SQL50; límite funcional, no total global |
| Configuración de página pública | JSON 150,000 bytes; hasta 60 menús/60 áreas/5 PDF/3 canales | SQL50; confirmado también por auditoría de integración pública |

Las llamadas de horarios van del cliente a Supabase. El límite de request de Vercel no es evidencia de que sus acciones de 8 MiB fallen. Sí debe probarse el tamaño máximo contra la configuración real del gateway de Supabase en un entorno de ensayo. No se debe quitar atomicidad dividiendo una acción de deshacer sin rediseñarla.

La lectura de horarios usa el final de una página corta como señal de fin. Si se reduce `max_rows` del API por debajo de 500, puede terminar antes de tiempo. Con el valor habitual de 1,000 esto no ocurre; conviene fijar y documentar esa dependencia o usar total/cursor verificable como los reportes.

## Lo que ya ayuda a escalar

El snapshot histórico contiene el índice parcial `v3_reservations_tenant_date_time (restaurant_id,event_date,event_time,id) WHERE deleted_at IS NULL`, índices tenant/fecha/estado, índices de búsqueda por trigramas y referencias FK. También existen índices tenant/orden para cotizaciones y tenant/fecha para horarios. No se encontró evidencia que justifique crear automáticamente índices duplicados o borrar los existentes. Hay índices parecidos solapados; cualquier consolidación debe basarse en uso y planes reales.

La biblioteca de listas ya ofrece cursor (`lib/cursor-pagination.ts`) y cotizaciones tiene una lectura de 25+1 por cursor (`lib/quote-data.ts:193`). Las exportaciones están acotadas; los reportes verifican conteos y duplicados para no mostrar totales incompletos como si fueran completos. La sincronización transmite invalidaciones pequeñas por canal privado del negocio, agrupa eventos durante 400 ms y consulta de nuevo bajo las reglas de acceso.

Las acciones de horarios se serializan con un advisory lock derivado del restaurante, y el plano usa la fila de su restaurante. No hay un único bloqueo global para todos los negocios en estos caminos. Sí hay contención posible dentro de un mismo negocio con varias escrituras simultáneas. El benchmark de abajo no prueba esos caminos de escritura.

## Modelo ilustrativo de concurrencia

Supuesto explícito, no medición: 1,000 negocios ×3 dispositivos con sesión activa, plano visible y permiso de buzón =3,000 dispositivos.

- Plano cada 30 s: 100 RPC/s.
- Contador del buzón cada 30 s: otros 100 RPC/s.
- Solo esos dos ciclos: **200 RPC/s, 720,000 por hora**.
- `v2_session_touch_active` cada 60 s: aproximadamente 50 RPC/s adicionales si todas las sesiones permanecen activas; la app nativa añade potencialmente `v2_session_remember_device` a esa cadencia. MFA, escrituras, búsquedas, refresh por foco e invalidaciones añaden más tráfico.
- Cerca de 3,000 conexiones Realtime si cada dispositivo mantiene un cliente conectado. Sobrepasa un límite de 500; puede caber en otro límite configurado, sujeto a mensajes/s y recursos.

El plano suspende su polling cuando está oculto, sin conexión, editando o guardando; el contador no consulta con documento oculto. Por ello el modelo presupone pantallas visibles y no debe presentarse como consumo inevitable. Dispositivos inactivos que cierren sesión reducen la demanda. Realtime fallido activa una consulta de respaldo cada 60 s: esa vía también debe incluirse en una prueba de carga.

## Benchmark sintético local reproducible

Archivos: `capacity/benchmark.cjs`, `capacity/benchmark-result.json`, `capacity/benchmark.log`. Se generaron 1,000 negocios con 1,000 reservas cada uno, y un negocio adicional con 100,000 reservas. Datos inventados, 20 columnas representativas; una sola tabla con PK, luego índice compuesto tenant/fecha/hora/id. El índice probado coincide en columnas/predicado con el índice histórico mencionado, pero no reproduce los demás índices, RLS, triggers, relaciones o consultas completas de producción.

Siete ejecuciones medidas por consulta después de calentamiento; la tabla muestra mediana y máximo observado de siete. No se presenta ese máximo como p95 estadístico.

| Consulta con índice por negocio/fecha | Mediana local | Máximo de 7 |
|---|---:|---:|
| Un día, negocio con 1,000 reservas | 0.69 ms | 3.64 ms |
| Primeras 50, negocio con 100,000 reservas | 1.71 ms | 2.67 ms |
| Página de 50 tras OFFSET 90,000 | 153.26 ms | 170.04 ms |
| Página equivalente usando cursor | 1.57 ms | 1.98 ms |
| COUNT/SUM SQL de las 100,000 reservas | 30.76 ms | 36.44 ms |
| Búsqueda OR por nombre/teléfono/notas en 100,000 reservas | 256.33 ms | 282.30 ms |

Sin el índice tenant/fecha, la consulta de un día requirió 327.38 ms de mediana y examinó 1,099,998 filas descartadas. Con él, el plan leyó 2 filas mediante índice. Ese estado sin índice es una comparación controlada, **no la estructura real observada**. En el negocio grande, el cursor fue unas 98 veces más rápido que OFFSET en este ensayo; no trasladar ese factor a producción.

Tamaños del ensayo: heap 360,316,928 bytes (343.63 MiB); índices PK+tenant/fecha 109,158,400 bytes (104.10 MiB); total 469,590,016 bytes (447.84 MiB). Fila sintética promedio medida: 309.20 bytes; JSON serializado promedio: 598.09 bytes. Son solo esa tabla y esos dos índices: faltan auditoría, recibos, catálogos, FK/GIN adicionales, TOAST real, versiones muertas, WAL y archivos. Extrapolación aritmética de esta misma forma: 10 millones de filas ≈4.0 GiB; **no** significa que el proyecto completo pueda guardar 10 millones en 4 GiB ni que pueda servirlos con un compute pequeño.

La agregación SQL de 100,000 filas devuelve un único resultado, mientras que la consolidación actual descargaría filas y se detendría en 10,000. La búsqueda OR del ensayo carece de índices de trigramas y sirve para mostrar un caso de lectura amplia; no diagnostica la consulta exacta de búsqueda de UnoMesa, que tiene índices y filtros distintos.

Reproducir desde un directorio con dependencias instaladas:

```bash
UNOMESA_SOURCE=/ruta/UNOMESA_FUNCIONAL node /ruta/capacity/benchmark.cjs
```

Por defecto escribe junto al script; `BENCHMARK_OUTPUT` permite otra ruta. Usa PGlite en memoria y no lee credenciales ni conecta a una base externa. Este ensayo alcanzó aproximadamente 1.61 GiB de RSS al terminar; reservar memoria suficiente localmente. No constituye prueba de capacidad de disco, conexiones o p95/p99 de producción.

## Límites de plataforma: distinguirlos del código

| Plataforma | Dato de documentación oficial | Interpretación |
|---|---|---|
| PostgreSQL | Tabla/relation de hasta 32 TB con páginas de 8 KB; límites prácticos anteriores | Millones de filas no alcanzan por sí mismos el máximo del motor |
| Supabase Pro | 8 GB de disco de base incluidos; ampliación disponible | Incluido no es un límite de filas. Disco y facturación deben vigilarse |
| Supabase Micro | 1 GB RAM, 60 conexiones DB y 200 clientes de pool; tamaño recomendado DB10GB | No equivale a 60 usuarios ni garantiza 200 dispositivos. Micro es la configuración confirmada por Marcelo; falta medir su carga efectiva |
| API Supabase | Respuestas habituales de máximo 1,000 filas, configurable | Requiere paginar; elevarlo no sustituye consultas acotadas |
| Timeout Supabase | Authenticated 8 s, anon 3 s por defecto según documentación | Comprobar ajustes reales; un query costoso puede fallar antes de agotar disco |
| Realtime Supabase | Tabla Pro con spend cap: 500 conexiones/500 mensajes por segundo; sin spend cap: 10,000/2,500, configurable | Dimensionar dispositivos y difusión, no únicamente negocios inscritos |
| Vercel Functions | Request estándar 4.5 MB; opción beta 20 MiB solo con requisitos específicos. Response 4.5 MB salvo streaming | Aplica a rutas Vercel; operaciones directas Supabase tienen otro camino |

Configuración confirmada por Marcelo el 28/11/2026: Vercel Pro y Supabase Pro con cómputo Micro. Se requiere inspeccionar el proyecto actual para conocer consumo, región, pooling, disco, spend cap, Realtime, timeout, max_rows, recursos/duración de Vercel y presupuestos. Esta confirmación no acredita miles de negocios simultáneos, no cambia los límites del producto y no justifica ampliar el plan sin mediciones.

## Siguiente validación para certificar capacidad

1. Inventario solo lectura actual: configuración y consumo, tamaños de tablas/índices, crecimiento diario, filas vivas/muertas, autovacuum, conexiones, consultas lentas, locks, edad de colas y límites Realtime.
2. Staging sin datos privados con distribución representativa: miles de tenants pequeños y varios grandes, historial, recibos, borrados lógicos, búsquedas, reportes, citas y horarios.
3. Prueba con sesiones y RLS reales de staging: carga gradual, varias conexiones, 30–60 minutos por nivel, caché fría/caliente, fallo Realtime, pérdida de red, lotes e importaciones. Medir p50/p95/p99, errores/timeouts, CPU/RAM/IOPS, waits/locks y retrasos de cola. No convertir tiempos PGlite en RPS.
4. Acordar objetivos de latencia/errores y carga pico antes de definir máximo soportado. Validar crecimiento y costo de almacenamiento con respaldo/restauración en entorno aislado.
5. Escalar compute/quotas y corregir consultas según el primer cuello medido. Particionar o separar proyectos solo si volumen, mantenimiento o aislamiento de recursos lo justifican; no es requisito automático por llegar a un millón de filas.

## Fuentes oficiales consultadas

- PostgreSQL, límites: https://www.postgresql.org/docs/current/limits.html
- Supabase, compute y disco: https://supabase.com/docs/guides/platform/compute-and-disk
- Supabase, tamaño de base/disco: https://supabase.com/docs/guides/platform/database-size
- Supabase, timeouts: https://supabase.com/docs/guides/database/postgres/timeouts
- Supabase, límite de respuesta/paginación: https://supabase.com/docs/reference/python/select (documentación vigente del servicio; JavaScript v1 también lo describe)
- Supabase, Realtime: https://supabase.com/docs/guides/realtime/limits
- Supabase, pooling: https://supabase.com/docs/guides/database/supavisor
- Vercel, Functions: https://vercel.com/docs/functions/limitations

Estas fuentes describen la plataforma. Las conclusiones sobre UnoMesa proceden del código, snapshot histórico y ensayo local, con las limitaciones indicadas.
