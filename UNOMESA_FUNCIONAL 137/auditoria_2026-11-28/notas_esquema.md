> Actualización: ya se recibió el diagnóstico actual de225funciones completas. Consultar INFORME.md y diagnostico_actual/. SQL74 fue revisado y ahora protege también los helpers de planes. Los valores de topes de registros por plan se comprobarán con el nuevo preflight. Las limitaciones históricas que siguen abajo describen la auditoría anterior.

# Auditoría de esquema y aislamiento por negocio · 28 noviembre 2026

## Evidencia y alcance

Se revisó el código actual de UNOMESA_FUNCIONAL (SQL 33–72), el catálogo histórico real exportado el 29 de octubre de 2026 y el SQL base histórico de septiembre como referencia. No se accedió a producción ni se cambiaron filas reales. El SQL base histórico no se debe incluir como instalación nueva ni volver a ejecutar.

El catálogo histórico contiene 58 tablas v2, todas con RLS habilitado; 89 políticas, 250 constraints, 119 triggers y 203 funciones v2. Las 67 definiciones completas incluidas no cubren toda la implementación histórica. Los roles anon/authenticated no tenían CREATE sobre public. Habilitar RLS no basta por sí solo para certificar autorización: hay RPC SECURITY DEFINER y escritores privilegiados que deben verificarse aparte.

Las pruebas usan PGlite, actores/negocios sintéticos A y B y copias exactas de las políticas/triggers y de v2_guard_tenant_reference/v2_accessible_restaurants del catálogo. Los resultados de sesión/MFA/soporte y las tablas mínimas del fixture son sintéticos; no representan una prueba con JWT real contra Supabase actual. El hash de accessible_restaurants del fixture ya existente coincide con el del catálogo histórico. Ninguna fila de negocio real se incluyó en los fixtures.

## Resultado de las políticas del núcleo

Las políticas históricas de 10 tablas principales aíslan lectura y escrituras de A/B: clientes, cotizaciones, reservas, ítems, productos, áreas de reservas, áreas de personal, empleados, turnos y horarios. Las filas ajenas no se leen ni actualizan/eliminan; INSERT con negocio ajeno se rechaza. También pasan revocación de membresía, rol lectura, bloqueo MFA y soporte temporal limitado al negocio autorizado.

Los guards históricos congelan id y restaurant_id en las 9 tablas núcleo con tenant directo. Verifican que client_id, quote_id, employee_id, shift_id y area_id de empleados/horarios correspondan al mismo negocio, incluso para un escritor privilegiado. Los ítems de cotización heredan el negocio de su cotización mediante RLS; su tabla real no necesita restaurant_id. El fixture de pruebas tiene un campo sintético adicional para facilitar casos uniformes; las políticas reales de ítems lo ignoran y resuelven el padre.

Los módulos privados nuevos (plano, seguimiento, buzón, sucursales, recibos/versiones de deshacer, etc.) habilitan RLS y revocan acceso directo al cliente. Sus RPC/servicios y la revisión de autenticación de otros agentes complementan este análisis.

## Hallazgo confirmado: cinco referencias privadas admitían un padre de otro negocio

Prioridad: media, defensa adicional de integridad ante errores de código privilegiado; no se confirmó un bypass de lectura entre clientes por esta vía.

Las FKs independientes existentes verifican que el negocio y el padre existan, pero no que pertenezcan juntos al mismo negocio:

| Tabla hija | Referencia |
|---|---|
| v2_floor_seatings | reservation_id → v2_reservations |
| v2_floor_quote_plans | quote_id → v2_quotes |
| v2_event_tasks | quote_id → v2_quotes |
| v2_event_tasks | reservation_id → v2_reservations |
| v2_public_requests | quote_id → v2_quotes |

Se reprodujeron los 5 INSERT cruzados usando service_role con BYPASSRLS y permisos explícitos de escritura en el fixture. Los permisos adicionales son exclusivamente una simulación de escritor privilegiado; no son cambios propuestos para producción. El acceso directo anon/authenticated sigue revocado. Las rutas RPC comprobadas filtran el negocio antes de escribir.

### Corrección preparada: 73_AISLAMIENTO_REFERENCIAS.sql

Migración nueva y transaccional, sin DML sobre datos, sin índices nuevos y sin escanear filas existentes. Instala un trigger en las cuatro tablas hijas para comprobar tenant de cada padre por su PK, con FOR KEY SHARE, y congela restaurant_id e identidad primaria. El helper usa SECURITY DEFINER, search_path vacío, identificadores de tabla fijos de los triggers y parámetros UUID, con EXECUTE revocado para PUBLIC/anon/authenticated.

Requiere que existan Plano, Seguimiento, Buzón y la protección histórica de identidad de cotizaciones/reservas; si falta algo, aborta sin instalación parcial. No exige reinstalar 72 ni los SQL antiguos. La existencia del guard previo se verifica, pero su definición debe confirmarse con el diagnóstico actual.

La protección actúa en INSERT/UPDATE futuros. No detecta ni repara retroactivamente registros cruzados que ya existieran. Las pruebas preservan a propósito cinco cruces sintéticos previos y verifican que no se cambie ningún dato durante dos instalaciones. Una modificación posterior de esas filas inválidas sería rechazada, por lo que se debe revisar el preflight antes de instalar, sin reparar automáticamente.

Compatibilidad de sucursales: inspección de v2_branch_copy_step del SQL56; copia productos, áreas, clientes y plano, no las cuatro tablas protegidas. No cambia sus funciones ni su flujo. No se afirma prueba integrada de todo el módulo de sucursales con el guard nuevo.

## Hallazgo adicional de integridad: identificadores de áreas en eventos

Prioridad: media/baja según exposición de REST directo; no es una fuga de lectura demostrada.

En el esquema histórico area_id de cotizaciones/reservas no tiene FK y el guard histórico no valida ese campo; el SQL61 añade area_ids UUID[] sin constraint de pertenencia. Las políticas permiten modificar una fila propia y el guard solo protege sus referencias históricas. Una prueba sintética confirma que un usuario autenticado A puede escribir un UUID de área B en area_id/area_ids de su propia cotización/reserva mediante DML directo, mientras la lectura del área B permanece bloqueada.

El RPC actualizado SQL61 rechaza área ajena (EVENT_AREAS), probado por el agente RPC. Las lecturas de áreas revisadas filtran restaurant_id. El hallazgo es consistencia de referencias en REST directo y arrays; no se debe presentar como acceso al contenido ajeno. No está cubierto por SQL73, dedicado a las cinco FKs privadas. Se preparó SQL75 separado, pendiente de confirmar el esquema real antes de ejecutar.

Otros límites de modelo: IDs de mesas/áreas del plano están en JSON y son locales a cada plano; recibos de deshacer contienen snapshots JSON. Su validez depende de la validación de RPC y no de FKs SQL. Las relaciones entre raíz/sucursal son deliberadamente entre restaurantes y requieren guard de grupo/propietario, no igualdad simple de restaurant_id.

## Diagnósticos preparados

- scripts/diagnostico_aislamiento_capacidad_2026-11-28.sql: BEGIN READ ONLY, timeout 15s, metadatos/estadísticas, todas tablas/vistas públicas y sus owners/ACL/RLS/opciones/definiciones de vistas, políticas/grants public/storage/realtime, todas funciones v2 con cuerpos, inventario/ACL de funciones públicas no-v2 y cuerpos de no-extensiones, índices/constraints/triggers/columnas/default ACL. No llama funciones de negocio ni exporta filas, tokens, contraseñas o roleconfig. Los cuerpos de funciones son código interno y se deben revisar antes de compartir. Finaliza en ROLLBACK.
- scripts/preflight_referencias_2026-11-28.sql: cinco contadores de inconsistencias; ningún nombre ni UUID. READ ONLY y timeout 15s. Puede recorrer muchas filas; si vence el timeout no hay resultado completo, no equivale a cero cruces. Si falta un módulo falla. No repara ni borra.

Para concluir sobre el estado desplegado faltan ambos resultados actuales, prueba de roles/JWT en un entorno aislado equivalente, revisión de todos los cuerpos históricos que antes no se exportaron y evidencia de los esquemas expuestos por PostgREST. El catálogo de octubre es evidencia histórica, no certificación de noviembre.

## Pruebas y archivos

- tests/tenant-isolation.test.cjs: 4 pruebas principales (incluye reproducción documentada del límite area_id/area_ids).
- tests/tenant-reference-hardening.test.cjs: 9 pruebas contando subpruebas; cinco cruces con service_role, instalación repetida sin cambios en filas/funciones anteriores, inmutabilidad, operaciones reales válidas de Plano/Seguimiento/Buzón, ACL cliente/helper, rollback por fila y transacción, precondición ausente sin instalación parcial, preflight y diagnóstico de lectura.
- tests/fixtures/tenant-isolation-snapshot-2026-10-29.json: fragmento de esquema/políticas real, sin filas de negocio.
- Logs en deep-audit/tenant-isolation-final.log y deep-audit/tenant-reference-final.log.

El trigger nuevo consulta padres por PK indexada y no añade validaciones de millones de filas al instalar. Estas pruebas funcionales no miden capacidad o latencia bajo concurrencia; no permiten prometer un número de negocios/filas soportados.


## Corrección adicional preparada: SQL75 de pertenencia de áreas

75_AISLAMIENTO_AREAS_EVENTOS.sql es una migración nueva transaccional sin DML. Requiere area_id UUID, area_ids UUID[] y guards históricos habilitados en cotizaciones, reservas y áreas de reservas. En INSERT y cuando realmente cambia alguno de esos campos, verifica por PK que cada UUID no nulo exista y pertenezca al negocio. Usa FOR KEY SHARE y orden estable de IDs. No redefine el estado activo/borrado lógico, duplicados, orden ni elementos null del array; no modifica su contenido.

Cuando los dos campos de áreas no cambian, permite editar el resto de un evento histórico, aunque su referencia fuese ajena o ya no exista. También permite limpiar area_id=null y area_ids='{}', o reenlazar con áreas propias existentes. Una área propia con borrado lógico sigue siendo válida para preservar compatibilidad. Los guards de identidad previos continúan evitando cambiar restaurant_id de eventos o áreas.

No corrige ni escanea referencias antiguas al instalar. scripts/preflight_areas_eventos_2026-11-28.sql entrega únicamente dos contadores (eventos, no cantidad de UUID): cotizaciones/reservas con alguna referencia ajena o inexistente. READ ONLY, timeout15s y ROLLBACK. Si vence el timeout no hay resultado completo.

Pruebas: tests/tenant-area-hardening.test.cjs reproduce INSERT/UPDATE cruzado autenticado antes75 y rechazo después con actores A/B; comprueba referencia propia única/múltiple, duplicados/null, área propia con borrado lógico, área faltante/ajena histórica sin cambios, limpieza/reenlace, conservación de todas las filas y funciones anteriores al instalar dos veces, rollback de lote, inmutabilidad del padre y fallo atómico por guard ausente o tipo incorrecto. Las pruebas locales no sustituyen la comprobación del esquema desplegado. Log: deep-audit/tenant-area-hardening.log.

Validación final del área: 8/8 pruebas pasan. Total de las tres suites nuevas de esquema/aislamiento: 21 pruebas pasan (4 histórico + 9 SQL73/diagnóstico + 8 SQL75). Revisión independiente de SQL73 y SQL75 sin bloqueos identificados.
