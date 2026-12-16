// Static server for the browser smoke test. It serves the fixtures and the
// built standalone file, and echoes form posts back as JSON.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4173);

const files = {
  '/': ['fixtures/opt-in.html', 'text/html'],
  '/opt-in.html': ['fixtures/opt-in.html', 'text/html'],
  '/server-rendered.html': ['fixtures/server-rendered.html', 'text/html'],
  '/activelayer-signals.min.js': ['../dist/activelayer-signals.min.js', 'text/javascript'],
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');

  if (req.method === 'POST' && url.pathname === '/submit') {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(Object.fromEntries(new URLSearchParams(body))));
    return;
  }

  const entry = files[url.pathname];
  if (!entry) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const content = await readFile(path.join(here, entry[0]));
    res.writeHead(200, { 'content-type': entry[1] + '; charset=utf-8' });
    res.end(content);
  } catch {
    res.writeHead(500).end('Run "pnpm build" first.');
  }
}).listen(port, '127.0.0.1');
