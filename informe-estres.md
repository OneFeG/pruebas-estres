Juan Felipe Gaviria Giraldo

Michael Stiven Zuleta Hernandez

# RutaSegura: capacidad, recuperación e integridad

**Conclusión sobre infraestructura:** 900 VU es el primer nivel medido que incumple el criterio. No es la capacidad exacta: la última medición aceptable es 600 VU. La recuperación de la latencia a los 7 minutos no equivale a recuperación del negocio: quedaron tres bloqueos sin reserva y un asiento con reserva duplicada.

## Criterios fijados antes del ensayo

| Decisión | Regla |
|---|---|
| Quiebre de servicio | Primer nivel estable con **error técnico > 5 % o p95 > 5.000 ms**. No usar el promedio de toda la prueba. |
| Error local | Denominador: solicitudes de negocio terminadas. Numerador: timeout, transporte, respuesta inesperada, rechazo por sobrecarga o pago en verificación. Un `409` de asiento ocupado y un pago de prueba rechazado son resultados válidos de negocio; se distinguen de la indisponibilidad. |
| Recuperación local | Tras bajar a 50 VU, comparar ventanas de 60 s con el p95 de los 2 minutos de base a 50 VU, después de 1 minuto de calentamiento. Confirmar al final de dos ventanas consecutivas con muestras, p95 ≤ 110 % de la base y error ≤ 5 %. Sin confirmación en 10 minutos: recuperación no demostrada. |
| Integridad | Cero nuevas ventas múltiples, bloqueos sin reserva vigente y duplicados vigentes respecto de la auditoría previa. Un solo caso nuevo hace fallar este criterio, aunque el p95 sea bueno. |

## Lectura de la tabla proporcionada

| VU | req/s | p95 | Error | Memoria API | Conexiones | Interpretación |
|---:|---:|---:|---:|---:|---:|---|
| 300 | 190 | 640 ms | 0,2 % | 410 MB | 31/50 | Cumple ambos umbrales. |
| 600 | 231 | 1.900 ms | 1,8 % | 620 MB | 50/50 | Cumple, pero ya no quedan conexiones libres si las 50 están ocupadas. La tabla no distingue abiertas de activas. |
| 900 | 236 | 4.700 ms | 6,9 % | 890 MB | 50/50 | Quiebre por error. Subir 50 % los VU solo añade 5 req/s. |
| 1.200 | 172 | 9.800 ms | 23,4 % | 1.350 MB | 50/50 | Incumple ambos umbrales; aumentar la concurrencia ya reduce el caudal. |
| 1.500 | 64 | timeout | 61,0 % | sin memoria; reinicio | sin dato | Falla catastrófica. «Timeout» no es un p95 numérico. |

El cruce está entre 600 y 900 VU si se supone degradación continua en ese tramo. No hay observaciones intermedias para ubicarlo mejor. El estancamiento del caudal, el pool al máximo y el cobro remoto dentro de la transacción son compatibles con esperas por conexión; no prueban por sí solos que PostgreSQL sea la causa. Harían falta tiempos de adquisición del pool, esperas SQL y CPU. La tabla no permite saber cuántos errores fueron rechazos controlados.

**Comparabilidad:** 620, 890 y 1.350 MB exceden un límite duro de 512 MiB para un único contenedor. Antes de atribuir diferencias a la aplicación, verificar si infraestructura midió una réplica, varias o el host y cuál era el límite efectivo. Los 600 ms y los 7 minutos son de infraestructura, no valores imputados a la ejecución local.

## Ensayo local y evidencia

Desde la raíz del repositorio, con Docker Compose que admita `!override`, k6 y Python 3.10+:

```powershell
docker compose -p ruta-ensayo -f docker-compose.yml -f k6/compose.ensayo.yml up -d --build
python k6/ejecutar.py
```

Usar un proyecto `ruta-ensayo` dedicado, con datos de muestra recientes; el ensayo crea reservas reales en esa base de laboratorio. No limpia bases ni elimina volúmenes. Los límites se verifican con `docker inspect` antes de k6. PostgreSQL y la pasarela no publican puertos, y la API solo se expone en `127.0.0.1:13080`. No se configura reinicio automático: un OOM puede dejar la API caída, resultado que no debe ocultarse con un reinicio manual.

- **Escalonado:** base común; 100, 300, 600, 900, 1.200 y 1.500 VU, cada nivel de 3 min incluye 1 s de transición y 179 s de meseta. Regreso a 50 VU y observación durante 10 min.
- **Pico:** base común; 50 → 1.200 VU en 20 s, meseta de 2 min, descenso en 1 s y observación a 50 VU durante 10 min. Ambos perfiles suman unos 46 min 22 s, sin construcción ni preparación.
- **Modelo:** VU cerrados con pausa de 1 s; aproximadamente 60 % búsquedas, 30 % mapas y 10 % intentos de reserva. Login de fixture fuera de la medición; un cliente compartido, dos destinos disjuntos e inventario aleatorio de 40 fechas por perfil. El 20 % de los intentos usa tarjeta aprobada, el resto rechazada para no agotar inventario. Las solicitudes se atribuyen a la ventana en que terminan; una iteración interrumpida al retirar un VU no cuenta como respuesta. Comparar req/s junto al p95: los VU por sí solos no miden demanda servida.
- **Telemetría:** CSV con hora UTC, CPU y memoria de la API (`docker stats`), conexiones totales y activas de `api_ensayo` (`pg_stat_activity`), reinicios, estado y señal OOM (`docker inspect`). Son muestras espaciadas, no máximos absolutos. Las conexiones de PostgreSQL no incluyen clientes esperando dentro del proceso Node.
- **Auditoría:** `k6/auditoria.sql` toma una instantánea consistente antes y después de cada perfil. Devuelve claves de viaje/asiento e identificadores para comparar casos, no solo totales. `sin_historial` distingue un huérfano literal de un bloqueo que solo tiene reservas históricas. Una venta múltiple puede ser también un duplicado: no sumar ambas categorías.

**Dónde leer los resultados propios:** cada corrida crea `evidencia/<fecha-hora>/`. `escalonado.md` y `pico.md` se generan al terminar cada perfil con req/s, error, p95, primer incumplimiento y recuperación. Los JSON, CSV y las auditorías antes/después permiten contrastar los resultados. Si falta el resumen de un perfil, no atribuirle un punto de quiebre ni un tiempo de recuperación. La comprobación inicial efectuada en PostgreSQL dio **0 / 0 / 0**; no sustituye la auditoría posterior.

## Resultados locales verificados

| Perfil | Último nivel aceptable medido | Primer nivel fuera de criterio | Recuperación a 50 VU |
|---|---|---|---|
| [Escalonado](evidencia/20261201-211004/escalonado.md) | 100 VU: p95 1,67 s, error 0 % | **300 VU**: p95 11,91 s, error 6,17 %. El caudal bajó de 70,1 a 67,4 req/s. | Base 223,6 ms. Primera ventana dentro de tolerancia: minuto 4; confirmación: minuto 5. |
| [Pico](evidencia/20261201-211004/pico.md) | Base de 50 VU: p95 291,3 ms, error 0 % | Meseta de **1.200 VU**: p95 12,02 s, error 53,70 %. La subida ya incumplió; este perfil no localiza el VU exacto del cruce. | Primera ventana dentro de tolerancia: minuto 4; confirmación: minuto 5. |

El quiebre local se acota entre 100 y 300 VU; infraestructura lo acota entre 600 y 900. En el escalonado local, a 1.500 VU falló el 68,66 % de las solicitudes terminadas, pero no hubo evidencia de reinicio ni de OOM. Ambas corridas llegaron a 50 conexiones abiertas y los máximos de memoria muestreados fueron 100,3 y 100,7 MiB, respectivamente. El pool lleno no prueba por sí solo que fuera el único cuello de botella.

La confirmación en el minuto 5 no significa latencia estable desde entonces: el escalonado volvió a superar la tolerancia en el minuto 8 y el pico en el 6. En la [auditoría posterior al escalonado](evidencia/20261201-211004/escalonado-despues.txt) y la [posterior al pico](evidencia/20261201-211004/pico-despues.txt), las tres consultas devolvieron **cero filas**, igual que antes de cada ensayo. No se reprodujeron los defectos de integridad reportados por infraestructura; esto no descarta que existan.

## Defectos de integridad

**Reserva duplicada:** viola la exclusividad de `(viaje_id, asiento)` para reservas vigentes. Es un defecto de concurrencia e integridad, aunque los clientes reciban HTTP 201. Dos UUID distintos no impiden vender el mismo derecho. En `src/repositorios/asientosRepo.ts`, comprobar `LIBRE` y cambiar el estado son operaciones separadas; el `UPDATE` no vuelve a comprobar el estado. El esquema tampoco impone unicidad para las reservas vigentes. Que dos reservas estén duplicadas no demuestra por sí solo dos cobros: conciliar estados e identificadores con la pasarela.

**Bloqueo huérfano:** viola la coherencia entre el estado del asiento y la reserva que lo justifica. No confundir con `EN_VERIFICACION`: ante un fallo de la pasarela, un bloqueo con esa reserva asociada no es un huérfano. En `reservaService.ts` el bloqueo y la inserción comparten transacción; interrumpirla antes del commit debería revertir ambos. No hay evidencia para atribuir los tres casos a ese camino concreto.

**Validación controlada:** usar fixtures desechables y dobles de pago, no tráfico real. Para exclusividad, una prueba de integración con clientes concurrentes debe exigir como poscondición a lo sumo una reserva vigente y un cobro por asiento. Para atomicidad, parametrizar fallos simulados antes y después de confirmar la transacción y comprobar desde otra sesión que queda el par coherente o no queda ninguno; repetir la auditoría después del drenaje y de la reconciliación. Comparar con un control secuencial y guardar IDs y trazas de commit/rollback. El estrés aumenta solapamientos y tiempos de espera; no significa que los defectos solo puedan ocurrir con muchos usuarios.

## Falla controlada y resiliencia

Una **falla controlada** rechaza parte del trabajo pronto con `429` (cuota) o `503` (capacidad temporal) y `Retry-After` válido, mantiene atendibles las solicitudes admitidas y no deja operaciones parciales. Esos rechazos **sí** cuentan como solicitudes no atendidas en el criterio de servicio. Una **falla catastrófica** pierde la capacidad de responder o necesita reiniciar, acumula timeouts o deja estados inválidos. Un `503` aislado no certifica que el sistema haya fallado de forma controlada.

| Mecanismo | Cómo verificarlo en el ensayo |
|---|---|
| Limitación de tasa por cliente | Aplicar una cuota conocida y mantener otro cliente por debajo de ella. Verificar `429` con `Retry-After` válido solo al superar la cuota, p95 del cliente de control y ausencia de reservas creadas por solicitudes rechazadas. |
| Cola acotada y límite de concurrencia antes del pool | Registrar profundidad, espera y ocupación; repetir el pico. La cola nunca debe rebasar el máximo configurado, el exceso recibe `503` temprano y la cola se vacía al bajar la carga sin OOM ni nuevos defectos SQL. |
| Circuit breaker de pagos | Con un doble de pasarela degradado, verificar apertura tras el umbral configurado, caída de llamadas a la dependencia y respuesta rápida sin doble cobro. Restaurar el doble: comprobar sondas limitadas, cierre y retorno al p95 base. Conciliar las operaciones con resultado incierto antes de permitir reintentos. |
