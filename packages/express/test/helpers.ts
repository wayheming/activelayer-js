import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface HttpResult {
  status: number;
  body: string;
  json(): unknown;
}

/** POST to a local test server. Uses node:http so the mocked `fetch` stays out of it. */
export function send(
  server: Server,
  path: string,
  options: { method?: string; body?: string; headers?: Record<string, string> } = {},
): Promise<HttpResult> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method: options.method ?? 'POST', headers: options.headers },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, body, json: () => JSON.parse(body) as unknown }),
        );
      },
    );
    req.on('error', reject);
    req.end(options.body);
  });
}

export const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
export const JSON_TYPE = { 'content-type': 'application/json' };
