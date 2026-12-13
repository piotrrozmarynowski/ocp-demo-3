'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT, 10) || 8080;
// Katalog na dane. W OpenShift jest tu zamontowany PersistentVolumeClaim.
const DATA_DIR = process.env.DATA_DIR || '/data';
const DATA_FILE = path.join(DATA_DIR, 'items.json');
const MAX_BODY = 10 * 1024;
const MAX_NAME = 100;

// --- Przechowywanie: jeden plik JSON z listą pozycji ---------------------------

function readItems() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

// Zapis atomowy: najpierw plik tymczasowy, potem rename. Awaria w trakcie zapisu
// nie zostawi uszkodzonego items.json.
function writeItems(items) {
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2));
  fs.renameSync(tmp, DATA_FILE);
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

  if (pathname === '/api/healthz') return send(res, 200, { status: 'ok' });

  if (pathname === '/api/items') {
    if (method === 'GET') return send(res, 200, readItems());
    if (method === 'POST') {
      const body = await readBody(req);
      if (!validName(body.name)) return send(res, 400, { error: `Nazwa jest wymagana (do ${MAX_NAME} znaków)` });
      const items = readItems();
      const item = { id: crypto.randomUUID(), name: body.name.trim(), done: false };
      items.push(item);
      writeItems(items);
      return send(res, 201, item);
    }
    return send(res, 405, { error: 'Metoda niedozwolona' });
  }

  const match = pathname.match(/^\/api\/items\/([\w-]+)$/);
  if (match) {
    const items = readItems();
    const index = items.findIndex((i) => i.id === match[1]);
    if (index === -1) return send(res, 404, { error: 'Nie ma takiej pozycji' });

    if (method === 'PATCH') {
      const body = await readBody(req);
      if (body.name !== undefined) {
        if (!validName(body.name)) return send(res, 400, { error: `Nazwa jest wymagana (do ${MAX_NAME} znaków)` });
        items[index].name = body.name.trim();
      }
      if (body.done !== undefined) {
        if (typeof body.done !== 'boolean') return send(res, 400, { error: 'Pole done musi być true albo false' });
        items[index].done = body.done;
      }
      writeItems(items);
      return send(res, 200, items[index]);
    }
    if (method === 'DELETE') {
      items.splice(index, 1);
      writeItems(items);
      return send(res, 204);
    }
    return send(res, 405, { error: 'Metoda niedozwolona' });
  }

  return send(res, 404, { error: 'Nie znaleziono' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    send(res, err.status || 500, { error: err.status ? err.message : 'Błąd serwera' });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`backend nasłuchuje na porcie ${PORT}, dane: ${DATA_FILE}`);
});

// Czytelne zamknięcie przy zatrzymaniu poda (SIGTERM z OpenShift).
process.on('SIGTERM', () => server.close(() => process.exit(0)));
