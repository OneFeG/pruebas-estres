# Resultado local: escalonado

Primer nivel medido fuera de criterio: vu_300.
Recuperacion confirmada: 5 min.

| Fase | Solicitudes | req/s | p95 (ms) | Error (%) |
|---|---:|---:|---:|---:|
| calentamiento | 2402 | 40.0 | 793.5 | 0.00 |
| base | 5195 | 43.3 | 223.6 | 0.02 |
| transicion | 408 | 68.0 | 12207.9 | 8.33 |
| vu_100 | 12540 | 70.1 | 1669.6 | 0.00 |
| vu_300 | 12063 | 67.4 | 11910.6 | 6.17 |
| vu_600 | 21536 | 120.3 | 12000.3 | 22.76 |
| vu_900 | 29050 | 162.3 | 11999.2 | 29.22 |
| vu_1200 | 28392 | 158.6 | 12003.7 | 36.12 |
| vu_1500 | 23187 | 129.5 | 16171.6 | 68.66 |
| bajada | 4 | 4.0 | 10853.8 | 25.00 |
| rec_1 | 1306 | 21.8 | 10516.6 | 5.74 |
| rec_2 | 508 | 8.5 | 12266.0 | 35.63 |
| rec_3 | 2708 | 45.1 | 433.0 | 0.00 |
| rec_4 | 2848 | 47.5 | 187.3 | 0.00 |
| rec_5 | 2813 | 46.9 | 206.8 | 0.00 |
| rec_6 | 2868 | 47.8 | 178.2 | 0.00 |
| rec_7 | 2844 | 47.4 | 200.3 | 0.00 |
| rec_8 | 2638 | 44.0 | 689.6 | 0.00 |
| rec_9 | 2773 | 46.2 | 243.2 | 0.00 |
| rec_10 | 2873 | 47.9 | 172.9 | 0.00 |

Auditoria: [escalonado-despues.txt](escalonado-despues.txt).
Recursos: [escalonado-recursos.csv](escalonado-recursos.csv).
