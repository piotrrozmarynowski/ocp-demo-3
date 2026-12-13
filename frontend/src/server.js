'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const INDEX = fs.readFileSync(path.join(__dirname, 'index.html'));

// Frontend tylko serwuje statyczną stronę. Wywołania /api trafiają do backendu
// przez Route (osobna ścieżka na tym samym hoście), a nie przez ten serwer.
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(INDEX);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`frontend nasłuchuje na porcie ${PORT}`);
});

// Czytelne zamknięcie przy zatrzymaniu poda (SIGTERM z OpenShift).
process.on('SIGTERM', () => server.close(() => process.exit(0)));
