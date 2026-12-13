'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = parseInt(process.env.PORT, 10) || 8080;
// Nazwa aplikacji pochodzi z ConfigMap (k8s/configmap.yaml) przez zmienną środowiskową.
const APP_NAME = process.env.APP_NAME || 'Lista zakupów';
// Data uruchomienia = moment startu procesu (a nie moment żądania).
const STARTED_AT = new Date();
const TEMPLATE = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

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

// Wiersze tabeli z informacją o podzie frontendu: [nazwa, wartość].
function collectRows() {
  return [
    ['Aplikacja uruchomiona', formatDate(STARTED_AT)],
    ['Czas działania procesu', formatDuration(process.uptime())],
    ['Pamięć procesu (RSS)', formatMB(process.memoryUsage().rss)],
    ['Pod', os.hostname()],
  ];
}

// Wstawia nazwę aplikacji i informacje o podzie do szablonu index.html.
function render() {
  const rows = collectRows()
    .map(([name, value]) => `<tr><th>${escapeHtml(name)}</th><td>${escapeHtml(value)}</td></tr>`)
    .join('\n      ');
  return TEMPLATE
    .replace('{{INFO_ROWS}}', () => rows)
    .replaceAll('{{APP_NAME}}', () => escapeHtml(APP_NAME));
}

// Frontend tylko serwuje stronę. Wywołania /api trafiają do backendu
// przez Route (osobna ścieżka na tym samym hoście), a nie przez ten serwer.
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(render());
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`frontend "${APP_NAME}" nasłuchuje na porcie ${PORT}, start: ${formatDate(STARTED_AT)}`);
});

// Czytelne zamknięcie przy zatrzymaniu poda (SIGTERM z OpenShift).
process.on('SIGTERM', () => server.close(() => process.exit(0)));
