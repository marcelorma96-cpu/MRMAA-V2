# UnoMesa — aislamiento y capacidad, contrastados con el diagnóstico actual

**Actualización:** 28 de noviembre de 2026, tras recibir el diagnóstico generado a las 23:16 de Guatemala (29/11, 05:16 UTC). Fuente de código: ZIP230 y revisión local de SQL74. Configuración confirmada por Marcelo: **Vercel Pro y Supabase Pro con cómputo Micro**.

**Regla 1:** no borrar, modificar ni sobrescribir datos reales existentes. Esta revisión leyó el CSV enviado y trabajó con pruebas locales ficticias. No se conectó a producción, no ejecutó las migraciones y no cambió registros ni planes contratados.

## Resultado y siguiente paso

El diagnóstico se ejecutó correctamente. Ya se conocen los cuerpos de las 225 funciones v2: deja de aplicar la limitación anterior de 84 cuerpos no exportados. Se revisaron las funciones sensibles que faltaban, las políticas y las dependencias de las migraciones. La disponibilidad del código no equivale a una prueba integral de todas las funciones con sesiones reales.

**SQL73 y SQL75 son compatibles con la estructura observada. SQL74 necesitaba una corrección para el alta inicial por correo; se corrigió y probó antes de recomendar su instalación. Debe usarse únicamente el SQL74 revisado de esta entrega.**

Antes de instalar, ejecutar `scripts/preflight_aislamiento_actual_2026-11-28.sql` y compartir su resultado JSON/CSV. Es una sola comprobación de lectura que sustituye ejecutar separadamente los dos preflight anteriores y añade controles del núcleo, configuración de límites y metadatos de una tabla legada. No repetir instalaciones anteriores ni SQL72.

Esta revisión no demuestra que los datos históricos carezcan de referencias inconsistentes: el primer diagnóstico exportó estructura y estadísticas, no esos contadores. Si aparecen problemas, se revisarán sin corregir ni borrar filas automáticamente. Las migraciones se aplicarán 73 → 74 revisado → 75 después de revisar el preflight. SQL73 puede bloquear futuras actualizaciones de una fila histórica inconsistente; SQL75 conserva áreas históricas cuando no se modifica su selección.

## Qué confirma el diagnóstico

| Elemento | Resultado del archivo |
|---|---|
| Base de datos | PostgreSQL 17.6; 45,239,443 bytes, aproximadamente 45.24 MB (43.14 MiB) |
| Tablas de la aplicación | 63 tablas v2, todas con RLS habilitado |
| Catálogo | 225 funciones v2 completas, 125 triggers, 90 políticas |
| Índices y restricciones | 192 índices válidos/listos y 267 restricciones marcadas validadas |
| Roles públicos | anon/authenticated sin BYPASSRLS ni CREATE sobre public |
| Relaciones públicas | 64 tablas; no se encontraron vistas públicas |
| Deshacer en Horarios | Sus funciones y tablas están presentes; no volver a ejecutar SQL72 |
| Nuevas protecciones | SQL73, SQL74 y SQL75 no estaban instaladas al exportar |

Las dos entradas `missing_static_rpc_names` son los guards de SQL73 y75 que precisamente faltan por instalar. No significan datos borrados. La ausencia de SQL74 se comprobó por sus funciones, no solo por esa lista.

Las estadísticas de filas son estimaciones y no permiten deducir borrados, cantidades exactas ni saturación. El número de conexiones es una captura momentánea, no una cantidad de usuarios. Los contadores acumulados de actividad/temporales no representan espacio ocupado actual. Tamaño pequeño de base no certifica rendimiento concurrente ni elimina la necesidad de medir CPU/RAM/consultas.

## Correcciones incluidas

| Cambio | Alcance y estado |
|---|---|
| Gestión de usuarios, ya en la revisión anterior | El código exige una membresía exacta antes de retirarla y conserva siempre la identidad Auth global. No se retiró a ningún usuario real. |
| Next16.4.6, ya incluido | Actualización de seguridad; solo Next y dependencias asociadas. |
| SQL73 | Valida cinco referencias privadas del plano, seguimiento y buzón; instalación sin cambios de filas existentes. Padres y guards históricos requeridos están presentes. |
| **SQL74 revisado** | Protege tres booleanos de facturación y dos helpers de planes, preservando alta inicial, cálculos existentes, servicio, soporte y sucursales. |
| SQL75 | Exige áreas del mismo negocio al insertar o cambiar selección en eventos; conserva referencias históricas intactas al editar otros campos. |

Las modificaciones de esta entrega respecto a ZIP230 son SQL74, pruebas y documentación, más un script de lectura. **El código web y los proyectos nativos no cambiaron.** Si Vercel ya se publicó con ZIP230, este ajuste no exige repetirlo. La corrección SQL no se aplica por publicar en Vercel.

### Por qué se corrigió SQL74

El cuerpo actual de `v2_finish_registration()` crea primero el restaurante y después inserta su primer miembro. Un trigger de esa inserción consulta `v2_billing_can_write()` antes de que exista la membresía. La versión anterior de SQL74 exigía ya esa membresía, por lo que bloquearía el alta por correo. Se reprodujo localmente con las funciones exactas del diagnóstico; la operación fallida se revirtió completa en la prueba, sin registros parciales.

El gate ahora permite evaluar el plan al usuario verificado que es propietario de una raíz **sin ninguna membresía**, después de comprobar sesión y MFA. No fuerza la vigencia del trial, no permite consultar otra empresa y no reactiva miembros inactivos. Una vez creada la membresía se usa la autorización normal. La primera alta y los límites posteriores del plan se probaron conjuntamente.

También se cerraron las consultas ajenas de `v2_plan_user_limit` y `v2_plan_has_schedules`: conservan sus cálculos actuales, pero rechazan al actor no autorizado con42501. No se usa NULL como un permiso implícito para saltarse un límite interno. Se preservaron los cuerpos de los triggers de límites/pago, el finalizador de registro, MFA, soporte y las calculadoras privadas existentes.

La migración instala funciones/permisos dentro de una transacción. **No contiene actualizaciones, borrados ni reparación masiva de registros existentes.** No está aplicada en producción.

## Aislamiento revisado y pendientes reales

La revisión actual encontró autorización por negocio y/o RLS en los guardados de cotizaciones/reservas, listados, reportes, importaciones, exportaciones y papelera antes no disponibles. No se confirmó una nueva lectura indebida de reservas, clientes o cotizaciones ajenas en ese alcance. Algunas relaciones de reportes dependen de RLS y de los guards de padres; por eso también se cuentan referencias históricas en el nuevo preflight.

Los guards actuales de identidad y de restaurantes accesibles coinciden exactamente con las funciones históricas usadas en las pruebas. Las tablas privadas de plano, tareas, buzón y deshacer no conceden lectura/escritura directa a anon/authenticated. Las políticas restrictivas de MFA y las comprobaciones por carpeta de Storage siguen presentes. No se inspeccionó el contenido de archivos subidos ni la configuración actual de privacidad de cada bucket.

Existe una tabla legada `public.reservas`, distinta de `v2_reservations`, con inserción anónima permitida y sin políticas de lectura/actualización/borrado. El ZIP no la utiliza, pero eso no descarta una web externa antigua. Antes de cambiar sus permisos hay que identificar su estructura y triggers: el preflight solo exporta esos metadatos, sin leer sus filas. **No se borró ni desactivó esa tabla.**

Se conserva el pendiente de concurrencia de gestión de usuarios: la comprobación de administradores y la retirada de acceso no forman una única transacción. La corrección web resuelve el defecto demostrado de borrado global ajeno, pero no se le atribuye una garantía de serialización adicional. La función de importación de reservas también requiere medir/acotar lotes grandes; no se reinterpretó eso como una fuga entre negocios.

No se certifica ausencia absoluta de cruces con una lectura de catálogo. Faltan el resultado de referencias, confirmación posterior de instalación, pruebas con sesiones reales en un entorno aislado equivalente y medición de carga. Las pruebas de esta entrega usan PGlite, tablas/JWT sintéticos y las definiciones SQL actuales seleccionadas.

## Capacidad: lo confirmado y lo que falta

La estructura por restaurante e índices compuestos permite organizar millones de registros. El ensayo anterior cargó **1,100,000 reservas ficticias en 1,001 negocios**. Es una prueba local de consultas, no una medición de Supabase Micro, RLS, red ni miles de usuarios simultáneos. Con índice por restaurante/fecha, las medianas locales fueron 1.71 ms para las primeras 50 filas de un negocio grande,153.26 ms con OFFSET 90000 y1.57 ms con cursor. No trasladar esas latencias a producción.

**Nuevo dato relevante:** `v2_guard_resource_limit()` está activo en clientes, cotizaciones y reservas. Consulta `v2_plan_limits.max_clients/max_quotes/max_reservations`; puede imponer topes por negocio/plan. El diagnóstico no contiene sus valores. El preflight los leerá sin cambiarlos. Un límite NULL no aplica ese tope; una estimación de cero filas de esa tabla no prueba que esté vacía. La ausencia de un máximo global bajo no significa ausencia de máximos por cuenta.

| Límite del producto | Valor observado en código |
|---|---|
| Reportes consolidados | 10,000 filas de origen y 20 MiB por consulta |
| Reportes operativos/seguimiento | Rango de hasta 366 días |
| Exportación de navegador / impresión | 10,000 /2,000 filas |
| Importación de clientes | 5,000 filas por archivo; lotes de 500 |
| Lectura de horarios | 10,000 filas y 20 MiB por rango |
| Acción de horarios | 5,000 casillas y 8 MiB; llamada directa a Supabase |
| Plano | 20 áreas, 200 mesas, JSON de 200,000 bytes |
| Lectura del plano | 2,000 reservas sumando día anterior, seleccionado y siguiente |

Para crecer, el principal cambio funcional pendiente es calcular agregaciones de reportes en PostgreSQL y devolver totales/grupos pequeños; aumentar la descarga del navegador no resuelve el límite. También hay que medir consultas periódicas por dispositivo, paginación profunda, conexiones Realtime, colas e historial de deshacer/auditoría. Como modelo explícito, mil negocios con tres dispositivos y mapa+buzón visibles generan unos 200 RPC/s solo por esos dos ciclos; no es una medición ni un máximo soportado.

Vercel Pro y Supabase Pro/Micro ya están confirmados. Siguen pendientes consumo, disco/crecimiento, región, pooling, spend cap, cuotas Realtime, recursos/duración de Functions y carga concurrente. No se cambió ningún plan ni se recomienda ampliar Micro solo por la cifra de registros. No se borrará historial para ahorrar espacio.

## Validación y uso de archivos

**Pase final actual: 44/44 pruebas aprobadas, cero fallos y cero omitidas, en seis archivos de prueba.** Se ejecutaron 32 casos de metadatos, guards, referencias y preflight, y 12 casos adicionales de registro con las funciones del diagnóstico. La revisión independiente confirmó que las 24 definiciones del fixture coinciden exactamente con el archivo enviado. Las 21 pruebas específicas de SQL74 forman parte de esos 44 casos, no se suman de nuevo. Se comprobó el fallo de la versión anterior, la corrección del alta, límites de plan, invitaciones, soporte, sucursales, instalación repetida, datos ficticios conservados y ausencia de ejecución de un trigger legado durante el preflight.

La suite de la revisión inicial obtuvo 760 aprobadas y 2 omitidas (Chromium opt-in), y build/TypeScript pasaron con Next16.4.6. Son resultados históricos del código web que no cambió en esta actualización; las nuevas pruebas SQL se enumeran arriba por separado. Los conteos de ejecuciones solapadas no se suman como casos únicos.

- `00_DIAGNOSTICO_REVISADO_2026-11-28.txt`: instrucciones vigentes.
- `scripts/preflight_aislamiento_actual_2026-11-28.sql`: siguiente archivo a ejecutar, solo lectura; 15 controles, configuración de límites y metadatos legados. Entregar la celda `comprobacion` como JSON o el resultado CSV.
- `73_AISLAMIENTO_REFERENCIAS.sql`, **`74_AISLAMIENTO_METADATOS_FACTURACION.sql` revisado**, `75_AISLAMIENTO_AREAS_EVENTOS.sql`: preparados para la instalación después de revisar la comprobación previa. No usar el SQL74 del ZIP anterior.
- `auditoria_2026-11-28/diagnostico_actual/`: notas y registros de esta revisión. La captura original sigue en el archivo CSV que proporcionó Marcelo; no se incluyeron filas comerciales reales en los fixtures.

Fuentes de plataforma consultadas en la auditoría inicial: [PostgreSQL17](https://www.postgresql.org/docs/17/limits.html), [Supabase cómputo](https://supabase.com/docs/guides/platform/compute-and-disk), [Realtime](https://supabase.com/docs/guides/realtime/limits), [Vercel Functions](https://vercel.com/docs/functions/limitations), [parche Next](https://nextjs.org/blog/november-2026-security-release). La evidencia del estado actual procede del CSV, no de esas páginas.
