\pset pager off
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
\echo Ventas multiples: dos o mas derechos de viaje no cancelados
SELECT viaje_id, asiento, count(*) AS ventas, array_agg(id ORDER BY id) AS ids
FROM reservas WHERE estado IN ('CONFIRMADA','USADA')
GROUP BY viaje_id, asiento HAVING count(*) > 1 ORDER BY 1,2;

\echo Bloqueos huerfanos: ninguna reserva que justifique el bloqueo
SELECT a.viaje_id, a.numero, a.bloqueado_hasta,
       NOT EXISTS (SELECT FROM reservas h WHERE (h.viaje_id,h.asiento)=(a.viaje_id,a.numero))
         AS sin_historial
FROM asientos a WHERE a.estado='BLOQUEADO' AND NOT EXISTS (
  SELECT FROM reservas r WHERE (r.viaje_id,r.asiento)=(a.viaje_id,a.numero)
  AND r.estado IN ('PENDIENTE','EN_VERIFICACION')
) ORDER BY 1,2;

\echo Reservas vigentes duplicadas: no contar rechazos ni cancelaciones historicas
SELECT viaje_id, asiento, count(*) AS reservas, array_agg(id ORDER BY id) AS ids
FROM reservas WHERE estado IN ('PENDIENTE','EN_VERIFICACION','CONFIRMADA','USADA')
GROUP BY viaje_id, asiento HAVING count(*) > 1 ORDER BY 1,2;
COMMIT;
