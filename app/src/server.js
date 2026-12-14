'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const PORT = parseInt(process.env.PORT, 10) || 8080;
// Nazwa aplikacji pochodzi z ConfigMap (k8s/configmap.yaml) przez zmienną środowiskową.
const APP_NAME = process.env.APP_NAME || 'Lista zakupów';
// Data uruchomienia = moment startu procesu (a nie moment żądania).
const STARTED_AT = new Date();
const TEMPLATE = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const MAX_BODY = 10 * 1024;
const MAX_NAME = 100;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

// --- Baza danych: PostgreSQL w osobnym podzie -----------------------------------
// Połączenie konfigurują zmienne PGHOST, PGPORT, PGDATABASE, PGUSER i PGPASSWORD
// (host i port w Deploymencie, reszta z Secretu).
const pool = new Pool();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Baza może wystartować później niż aplikacja, więc próbujemy do skutku.
async function initDb() {
  for (;;) {
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS items (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        done BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
      console.log('baza danych gotowa');
      return;
    } catch (err) {
      console.error(`czekam na bazę danych: ${err.message}`);
      await sleep(2000);
    }
  }
}

// --- Strona: szablon index.html + nazwa aplikacji + informacje o podzie ----------

// Format: YYYY-MM-DD HH:mm:ss (czas lokalny procesu; strefę ustawia zmienna TZ).
function formatDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
         `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function formatMB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDuration(totalSeconds) {
  const s = Math.floor(totalSeconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${d > 0 ? `${d} d ` : ''}${h} h ${m} min ${s % 60} s`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// Wiersze tabeli z informacją o podzie: [nazwa, wartość].
function collectRows() {
  return [
    ['Aplikacja uruchomiona', formatDate(STARTED_AT)],
    ['Czas działania procesu', formatDuration(process.uptime())],
    ['Pamięć procesu (RSS)', formatMB(process.memoryUsage().rss)],
    ['Pod', os.hostname()],
    ['Baza danych', `${process.env.PGHOST}:${process.env.PGPORT}/${process.env.PGDATABASE}`],
    // UWAGA: tylko do demonstracji, jak Secret trafia do poda. Strona jest publiczna,
    // więc w prawdziwej aplikacji nigdy nie pokazuje się haseł.
    ['Hasło do bazy (Secret)', process.env.PGPASSWORD || 'brak danych'],
  ];
}

function render() {
  const rows = collectRows()
    .map(([name, value]) => `<tr><th>${escapeHtml(name)}</th><td>${escapeHtml(value)}</td></tr>`)
    .join('\n      ');
  return TEMPLATE
    .replace('{{INFO_ROWS}}', () => rows)
    .replaceAll('{{APP_NAME}}', () => escapeHtml(APP_NAME));
}

// --- Pomocnicze funkcje HTTP ----------------------------------------------------

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > MAX_BODY) {
        reject(Object.assign(new Error('Za duże żądanie'), { status: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Niepoprawny JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function validName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= MAX_NAME;
}

// --- Endpointy -----------------------------------------------------------------

async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  const method = req.method;

  // Liveness: proces żyje. Readiness: baza odpowiada (inaczej pod nie dostaje ruchu).
  if (pathname === '/livez') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  if (pathname === '/healthz') {
    try {
      await pool.query('SELECT 1');
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      return res.end('baza niedostępna');
    }
  }

  // Demo: kończy proces Node.js z kodem 1. 
  if (pathname === '/api/kill') {
    if (method !== 'POST') return send(res, 405, { error: 'Metoda niedozwolona' });
    console.log(`killApp: kończę proces na żądanie (pod ${os.hostname()})`);
    res.on('finish', () => process.exit(1));
    return send(res, 202, { pod: os.hostname() });
  }

  if (pathname === '/api/items') {
    if (method === 'GET') {
      const { rows } = await pool.query('SELECT id, name, done FROM items ORDER BY created_at, id');
      return send(res, 200, rows);
    }
    if (method === 'POST') {
      const body = await readBody(req);
      if (!validName(body.name)) return send(res, 400, { error: `Nazwa jest wymagana (do ${MAX_NAME} znaków)` });
      const { rows } = await pool.query(
        'INSERT INTO items (id, name) VALUES ($1, $2) RETURNING id, name, done',
        [crypto.randomUUID(), body.name.trim()],
      );
      return send(res, 201, rows[0]);
    }
    return send(res, 405, { error: 'Metoda niedozwolona' });
  }

  const match = pathname.match(new RegExp(`^/api/items/(${UUID})$`, 'i'));
  if (match) {
    if (method === 'PATCH') {
      const body = await readBody(req);
      if (body.name !== undefined && !validName(body.name)) {
        return send(res, 400, { error: `Nazwa jest wymagana (do ${MAX_NAME} znaków)` });
      }
      if (body.done !== undefined && typeof body.done !== 'boolean') {
        return send(res, 400, { error: 'Pole done musi być true albo false' });
      }
      // COALESCE: pole, którego nie podano (null), zostaje bez zmian.
      const { rows } = await pool.query(
        `UPDATE items SET name = COALESCE($2, name), done = COALESCE($3, done)
         WHERE id = $1 RETURNING id, name, done`,
        [match[1], body.name === undefined ? null : body.name.trim(), body.done ?? null],
      );
      return rows.length ? send(res, 200, rows[0]) : send(res, 404, { error: 'Nie ma takiej pozycji' });
    }
    if (method === 'DELETE') {
      const { rowCount } = await pool.query('DELETE FROM items WHERE id = $1', [match[1]]);
      return rowCount ? send(res, 204) : send(res, 404, { error: 'Nie ma takiej pozycji' });
    }
    return send(res, 405, { error: 'Metoda niedozwolona' });
  }

  if (pathname.startsWith('/api/')) return send(res, 404, { error: 'Nie znaleziono' });

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(render());
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    send(res, err.status || 500, { error: err.status ? err.message : 'Błąd serwera' });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`${APP_NAME} nasłuchuje na porcie ${PORT}, start: ${formatDate(STARTED_AT)}`);
});
initDb();

// Czytelne zamknięcie przy zatrzymaniu poda (SIGTERM z OpenShift).
process.on('SIGTERM', () => server.close(() => pool.end().then(() => process.exit(0))));
