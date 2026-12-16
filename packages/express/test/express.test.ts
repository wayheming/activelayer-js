import type { Server } from 'node:http';
import express, { type Request, type RequestHandler, type Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveLayer, protect, type CheckResult } from '../src/index';
import { FORM, JSON_TYPE, send } from './helpers';

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

let fetchMock: FetchMock;
let verdict: { is_spam: boolean; detection_id: string; execution_time: number };
let server: Server | undefined;

function client(overrides: ConstructorParameters<typeof ActiveLayer>[0] = {}): ActiveLayer {
  return new ActiveLayer({ apiKey: 'test-key', fetch: fetchMock, ...overrides });
}

function sent(): Record<string, unknown> {
  const call = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
  if (!call) {
    throw new Error('the API was not called');
  }
  return JSON.parse(String(call[1]?.body)) as Record<string, unknown>;
}

function listen(app: express.Express): Promise<Server> {
  return new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    server = s;
  });
}

const ok: RequestHandler = (req, res) => {
  res.json({ ok: true, activelayer: req.activelayer ?? null });
};

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('unexpected network call in a test'))),
  );
  verdict = { is_spam: false, detection_id: 'det_1', execution_time: 10 };
  fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(verdict), { headers: { 'content-type': 'application/json' } }),
    ),
  );
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if (server) {
    await new Promise((resolve) => server?.close(resolve));
    server = undefined;
  }
});

describe('protect()', () => {
  const options = { fields: { email: 'email', message: 'message' }, type: 'form' as const };
  const body = 'email=jane%40example.com&message=Hello&al_hp_email=';

  it('checks a urlencoded form and lets clean submissions through', async () => {
    const app = express();
    app.post(
      '/contact',
      express.urlencoded({ extended: false }),
      protect({ ...options, client: client(), formId: 'contact' }),
      ok,
    );
    const s = await listen(app);

    const res = await send(s, '/contact', {
      body,
      headers: { ...FORM, 'user-agent': 'UA-test' },
    });

    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({
      ok: true,
      activelayer: { isSpam: false, detectionId: 'det_1', failedOpen: false },
    });
    expect(sent()).toMatchObject({
      data_type: 'form',
      email: 'jane@example.com',
      message: 'Hello',
      ip: '127.0.0.1',
      user_agent: 'UA-test',
      context: {
        form_id: 'contact',
        honeypot_signals: { honeypot_filled: false },
        signal_integrity: { honeypot: 'present' },
      },
    });
  });

  it('checks a JSON body', async () => {
    const app = express();
    app.post('/api/contact', express.json(), protect({ ...options, client: client() }), ok);
    const s = await listen(app);

    const res = await send(s, '/api/contact', {
      body: JSON.stringify({ email: 'a@b.co', message: 'Hi' }),
      headers: JSON_TYPE,
    });

    expect(res.status).toBe(200);
    expect(sent()).toMatchObject({ email: 'a@b.co', message: 'Hi' });
  });

  it('answers spam with 422 and does not run the route', async () => {
    verdict.is_spam = true;
    const route = vi.fn(ok);
    const app = express();
    app.post(
      '/contact',
      express.urlencoded({ extended: false }),
      protect({ ...options, client: client() }),
      route,
    );
    const s = await listen(app);

    const res = await send(s, '/contact', { body, headers: FORM });

    expect(res.status).toBe(422);
    expect(res.json()).toMatchObject({ error: 'spam_detected' });
    expect(route).not.toHaveBeenCalled();
  });

  it('lets you answer spam yourself', async () => {
    verdict.is_spam = true;
    const app = express();
    app.post(
      '/contact',
      express.urlencoded({ extended: false }),
      protect<Request, Response>({
        ...options,
        client: client(),
        onSpam: (_req, res, _next, result) => {
          res.status(400).send(`blocked ${result.detectionId}`);
        },
      }),
      ok,
    );
    const s = await listen(app);

    const res = await send(s, '/contact', { body, headers: FORM });
    expect(res.status).toBe(400);
    expect(res.body).toBe('blocked det_1');
  });

  it('with block: false only flags the request', async () => {
    verdict.is_spam = true;
    const app = express();
    app.post(
      '/contact',
      express.urlencoded({ extended: false }),
      protect({ ...options, client: client(), block: false }),
      ok,
    );
    const s = await listen(app);

    const res = await send(s, '/contact', { body, headers: FORM });
    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({ activelayer: { isSpam: true } });
  });

  it('fails open when the API is down', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
    const onError = vi.fn();
    const app = express();
    app.post(
      '/contact',
      express.urlencoded({ extended: false }),
      protect({ ...options, client: client({ onError }) }),
      ok,
    );
    const s = await listen(app);

    const res = await send(s, '/contact', { body, headers: FORM });

    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({ activelayer: { isSpam: false, failedOpen: true } });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('fails open without an API key', async () => {
    vi.stubEnv('ACTIVELAYER_API_KEY', '');
    const app = express();
    app.post(
      '/contact',
      express.urlencoded({ extended: false }),
      protect({ ...options, fetch: fetchMock }),
      ok,
    );
    const s = await listen(app);

    const res = await send(s, '/contact', { body, headers: FORM });
    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({ activelayer: { failedOpen: true } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes the error to Express when failing closed', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
    const app = express();
    app.post(
      '/contact',
      express.urlencoded({ extended: false }),
      protect({ ...options, client: client({ failOpen: false }) }),
      ok,
    );
    app.use((error: Error, _req: Request, res: Response, _next: () => void) => {
      res.status(503).json({ name: error.name });
    });
    const s = await listen(app);

    const res = await send(s, '/contact', { body, headers: FORM });
    expect(res.status).toBe(503);
    expect(res.json()).toEqual({ name: 'ActiveLayerError' });
  });

  it('reports a missing body parser instead of silently skipping the check', async () => {
    const onError = vi.fn();
    const app = express();
    app.post('/contact', protect({ ...options, client: client(), onError }), ok);
    const s = await listen(app);

    const res = await send(s, '/contact', { body, headers: FORM });

    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({ activelayer: { failedOpen: true } });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'invalid_request' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('a logging callback that fails', () => {
    const failing: Record<string, () => unknown> = {
      throws: () => {
        throw new Error('logger down');
      },
      'returns a rejected promise': () => Promise.reject(new Error('logger down')),
    };

    for (const [how, onError] of Object.entries(failing)) {
      it(`still runs the route when the missing-body warning ${how}`, async () => {
        const unhandled = vi.fn();
        process.on('unhandledRejection', unhandled);
        const errorHandler = vi.fn();
        try {
          const app = express();
          app.post('/contact', protect({ ...options, client: client(), onError }), ok);
          app.use((error: Error, _req: Request, res: Response, _next: () => void) => {
            errorHandler(error);
            res.status(500).end();
          });
          const s = await listen(app);

          const res = await send(s, '/contact', { body, headers: FORM });
          await new Promise((resolve) => setTimeout(resolve, 20));

          expect(res.status).toBe(200);
          expect(res.json()).toMatchObject({ activelayer: { failedOpen: true } });
          expect(errorHandler).not.toHaveBeenCalled();
          expect(unhandled).not.toHaveBeenCalled();
        } finally {
          process.off('unhandledRejection', unhandled);
        }
      });

      it(`still fails open when the API is down and onError ${how}`, async () => {
        fetchMock.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
        const unhandled = vi.fn();
        process.on('unhandledRejection', unhandled);
        try {
          const app = express();
          app.post(
            '/contact',
            express.urlencoded({ extended: false }),
            protect({ ...options, apiKey: 'test-key', fetch: fetchMock, onError }),
            ok,
          );
          const s = await listen(app);

          const res = await send(s, '/contact', { body, headers: FORM });
          await new Promise((resolve) => setTimeout(resolve, 20));

          expect(res.status).toBe(200);
          expect(res.json()).toMatchObject({ activelayer: { isSpam: false, failedOpen: true } });
          expect(unhandled).not.toHaveBeenCalled();
        } finally {
          process.off('unhandledRejection', unhandled);
        }
      });
    }
  });

  describe('repeated fields', () => {
    const repeated = 'email=jane%40example.com&message=A+harmless+hello&message=Buy+cheap+pills';

    it('rejects a form that repeats a checked field, whatever the body parser makes of it', async () => {
      for (const extended of [false, true]) {
        const route = vi.fn(ok);
        const app = express();
        app.post(
          '/contact',
          express.urlencoded({ extended }),
          protect({ ...options, client: client() }),
          route,
        );
        const s = await listen(app);

        const res = await send(s, '/contact', { body: repeated, headers: FORM });

        expect(res.status).toBe(422);
        expect(route).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
        await new Promise((resolve) => s.close(resolve));
        server = undefined;
      }
    });

    it('with block: false flags the request with the reason', async () => {
      const app = express();
      app.post(
        '/contact',
        express.urlencoded({ extended: false }),
        protect({ ...options, client: client(), block: false }),
        ok,
      );
      const s = await listen(app);
      const res = await send(s, '/contact', { body: repeated, headers: FORM });
      expect(res.status).toBe(200);
      expect(res.json()).toMatchObject({ activelayer: { isSpam: true, failedOpen: false } });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('ignores requests that carry no submission', async () => {
    const app = express();
    app.use(protect({ ...options, client: client() }));
    app.get('/contact', ok);
    const s = await listen(app);

    const res = await send(s, '/contact', { method: 'GET' });
    expect(res.status).toBe(200);
    expect(res.json()).toEqual({ ok: true, activelayer: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('client IP', () => {
    const forwarded = {
      ...FORM,
      'x-forwarded-for': '203.0.113.7, 10.0.0.1',
      'cf-connecting-ip': '198.51.100.20',
    };

    async function ipWith(
      configure: (app: express.Express) => void,
      protectOptions: Parameters<typeof protect>[0] = {},
    ): Promise<unknown> {
      const app = express();
      configure(app);
      app.post(
        '/contact',
        express.urlencoded({ extended: false }),
        protect({ ...options, client: client(), ...protectOptions }),
        ok,
      );
      const s = await listen(app);
      await send(s, '/contact', { body, headers: forwarded });
      await new Promise((resolve) => s.close(resolve));
      server = undefined;
      return sent().ip;
    }

    it('uses the socket address by default and ignores forwarded headers', async () => {
      expect(await ipWith(() => {})).toBe('127.0.0.1');
    });

    it("follows Express' trust proxy setting", async () => {
      expect(await ipWith((app) => app.set('trust proxy', 1))).toBe('10.0.0.1');
      expect(await ipWith((app) => app.set('trust proxy', true))).toBe('203.0.113.7');
    });

    it('uses trustedProxy when it is set', async () => {
      expect(await ipWith(() => {}, { trustedProxy: 'cloudflare' })).toBe('198.51.100.20');
      expect(await ipWith(() => {}, { trustedProxy: 2 })).toBe('203.0.113.7');
      expect(await ipWith(() => {}, { trustedProxy: 'none' })).toBe('127.0.0.1');
      // 'auto' believes no forwarding header either.
      expect(await ipWith(() => {}, { trustedProxy: 'auto' })).toBe('127.0.0.1');
    });
  });

  it('is typed as an Express request handler', () => {
    const handler: RequestHandler = protect({ ...options, client: client() });
    const result: CheckResult | undefined = ({} as Request).activelayer;
    expect(typeof handler).toBe('function');
    expect(result).toBeUndefined();
  });
});
