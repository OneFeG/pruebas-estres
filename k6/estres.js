import http from 'k6/http';
import exec from 'k6/execution';
import { sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

// Solo la API del Compose aislado; no se aceptan destinos externos.
const base = 'http://127.0.0.1:13080';
const perfil = __ENV.PERFIL || 'escalonado';
if (!['escalonado', 'pico'].includes(perfil)) throw new Error('Perfil desconocido');
const etapas = [];
const ventanas = [];
let fin = 0;
function etapa(s, target, fase) {
  etapas.push({ duration: `${s}s`, target });
  ventanas.push({ fin: fin += s, fase });
}
etapa(60, 50, 'calentamiento');
etapa(120, 50, 'base');
if (perfil === 'escalonado') {
  for (const vu of [100, 300, 600, 900, 1200, 1500]) {
    etapa(1, vu, 'transicion');
    etapa(179, vu, `vu_${vu}`);
  }
} else {
  etapa(20, 1200, 'subida');
  etapa(120, 1200, 'vu_1200');
}
etapa(1, 50, 'bajada');
for (let i = 1; i <= 10; i++) etapa(60, 50, `rec_${i}`);

const latencia = new Trend('latencia_ms', true);
const error = new Rate('error_tecnico');
const resultados = new Counter('resultados_http');
const thresholds = {};
const fases = [...new Set(ventanas.map(v => v.fase))];
for (const f of fases) {
  thresholds[`latencia_ms{fase:${f}}`] = ['p(95)<=5000'];
  thresholds[`error_tecnico{fase:${f}}`] = ['rate<=0.05'];
}
for (const clase of ['valida', 'conflicto', 'controlada', 'otro_error', 'verificacion']) {
  thresholds[`resultados_http{clase:${clase}}`] = ['count>=0'];
}
export const options = {
  scenarios: { carga: { executor: 'ramping-vus', startVUs: 50, stages: etapas,
    gracefulRampDown: '0s', gracefulStop: '0s' } },
  thresholds, summaryTrendStats: ['count', 'p(95)'],
};

export function setup() {
  const login = http.post(`${base}/auth/login`, JSON.stringify({
    email: 'regular@rutasegura.test', clave: 'Clave123*',
  }), { headers: { 'Content-Type': 'application/json' } });
  if (login.status !== 200) throw new Error('Login de prueba fallido');
  const fechas = [], viajes = [];
  for (let i = 1; i <= 40; i++) {
    const dia = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
    const destino = perfil === 'pico' ? 'Cali' : 'Bogot%C3%A1';
    const url = `${base}/viajes?origen=Medell%C3%ADn&destino=${destino}&fecha=${dia}`;
    const r = http.get(url);
    if (r.status !== 200 || !r.json().length) throw new Error(`Sin viajes para ${dia}`);
    fechas.push(url);
    viajes.push(...r.json().map(v => v.id));
  }
  return { token: login.json('token'), fechas, viajes };
}
function azar(xs) { return xs[Math.floor(Math.random() * xs.length)]; }
export default function (d) {
  const x = Math.random();
  const p = { timeout: '12s', tags: { name: x < .6 ? 'buscar' : x < .9 ? 'mapa' : 'reservar' } };
  let r;
  if (x < .6) r = http.get(azar(d.fechas), p);
  else if (x < .9) r = http.get(`${base}/viajes/${azar(d.viajes)}/asientos`, p);
  else {
    p.headers = { Authorization: `Bearer ${d.token}`, 'Content-Type': 'application/json' };
    r = http.post(`${base}/reservas`, JSON.stringify({ viajeId: azar(d.viajes),
      asiento: 1 + Math.floor(Math.random() * 40),
      tarjeta: Math.random() < .2 ? '4111111111111111' : '4000000000000002' }), p);
  }
  const segundos = (Date.now() - exec.scenario.startTime) / 1000;
  const fase = (ventanas.find(v => segundos < v.fin) || ventanas[ventanas.length - 1]).fase;
  let clase = 'otro_error';
  if (x < .9 && r.status === 200) clase = 'valida';
  if (x >= .9 && r.status === 409) clase = 'conflicto';
  if (x >= .9 && r.status === 201) {
    const estado = r.json('estado');
    if (['CONFIRMADA', 'RECHAZADA'].includes(estado)) clase = 'valida';
    else if (estado === 'EN_VERIFICACION') clase = 'verificacion';
  }
  if ([429, 503].includes(r.status) && r.headers['Retry-After']) clase = 'controlada';
  resultados.add(1, { clase });
  error.add(!['valida', 'conflicto'].includes(clase), { fase });
  latencia.add(r.timings.duration, { fase });
  sleep(1);
}

export function handleSummary(data) {
  const filas = fases.map(fase => {
    const t = data.metrics[`latencia_ms{fase:${fase}}`]?.values || {};
    const e = data.metrics[`error_tecnico{fase:${fase}}`]?.values || {};
    const segundos = ventanas.reduce((s, v, i) => s + (v.fase === fase
      ? v.fin - (i ? ventanas[i - 1].fin : 0) : 0), 0);
    return { fase, n: t.count || 0, req_s: (t.count || 0) / segundos,
      p95_ms: t['p(95)'], error: e.rate };
  });
  const b = filas.find(r => r.fase === 'base');
  const rec = filas.filter(r => r.fase.startsWith('rec_'));
  const ok = r => r.n > 0 && r.p95_ms <= b.p95_ms * 1.1 && r.error <= .05;
  const i = rec.findIndex((r, j) => j > 0 && ok(rec[j - 1]) && ok(r));
  const quiebre = filas.find(r => r.fase.startsWith('vu_') && r.n && (r.error > .05 || r.p95_ms > 5000));
  const clases = Object.fromEntries(['valida', 'conflicto', 'controlada', 'otro_error', 'verificacion']
    .map(c => [c, data.metrics[`resultados_http{clase:${c}}`]?.values.count || 0]));
  const informe = { perfil, filas, clases, primer_escalon_fuera: quiebre?.fase || null,
    recuperacion_confirmada_min: b.n && i >= 0 ? i + 1 : null };
  return { stdout: JSON.stringify(informe, null, 2) + '\n',
    ...(__ENV.RESUMEN ? { [__ENV.RESUMEN]: JSON.stringify(informe, null, 2) } : {}) };
}
