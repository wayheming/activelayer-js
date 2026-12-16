import { ActiveLayer, type CheckResult } from '@activelayer/core';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { z as z3 } from 'zod/v3';
import {
  checkSubmission,
  createActiveLayer,
  notSpam,
  safeParseNotSpam,
  withActiveLayer,
  type SafeParseSchemaLike,
} from '../src/index';

const headersMock = vi.hoisted(() => vi.fn());
vi.mock('next/headers', () => ({ headers: headersMock }));

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

let fetchMock: FetchMock;
let warn: ReturnType<typeof vi.spyOn>;
let verdict: { is_spam: boolean; detection_id: string; execution_time: number };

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

function contactForm(extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('email', 'jane@example.com');
  form.set('name', 'Jane');
  form.set('message', 'Hello');
  for (const [key, value] of Object.entries(extra)) {
    form.set(key, value);
  }
  return form;
}

beforeEach(() => {
  // No test may reach the network: a call that is not mocked fails loudly.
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
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  headersMock.mockReset();
  // Next.js 15 and later: headers() returns a promise.
  headersMock.mockImplementation(() =>
    Promise.resolve(
      new Headers({
        'user-agent': 'Mozilla/5.0 (test)',
        'x-forwarded-for': '203.0.113.7, 10.0.0.1',
        'cf-connecting-ip': '198.51.100.20',
      }),
    ),
  );
});

afterEach(() => {
  warn.mockRestore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('checkSubmission', () => {
  it('reads the IP address and user agent from headers()', async () => {
    const result = await checkSubmission(contactForm(), {
      client: client(),
      trustedProxy: 2,
      fields: { email: 'email', name: 'name', message: 'message' },
      type: 'form',
      formId: 'contact',
    });

    expect(result).toMatchObject({ isSpam: false, detectionId: 'det_1', failedOpen: false });
    expect(headersMock).toHaveBeenCalledTimes(1);
    expect(sent()).toMatchObject({
      data_type: 'form',
      email: 'jane@example.com',
      name: 'Jane',
      message: 'Hello',
      ip: '203.0.113.7',
      user_agent: 'Mozilla/5.0 (test)',
      context: { form_id: 'contact' },
    });
  });

  it('supports the synchronous headers() of Next.js 14', async () => {
    headersMock.mockImplementation(
      () => new Headers({ 'user-agent': 'UA14', 'x-forwarded-for': '203.0.113.14' }),
    );
    await checkSubmission(contactForm(), { client: client(), trustedProxy: 1 });
    expect(sent()).toMatchObject({ ip: '203.0.113.14', user_agent: 'UA14' });
  });

  describe('the visitor IP by default', () => {
    it('believes no forwarding header on a self-hosted app and sends no IP', async () => {
      headersMock.mockImplementation(() =>
        Promise.resolve(
          new Headers({
            'user-agent': 'Mozilla/5.0 (test)',
            'x-forwarded-for': '6.6.6.6',
            'x-real-ip': '6.6.6.6',
            'cf-ray': '8f1a2b3c4d5e6f70-AMS',
            'cf-connecting-ip': '6.6.6.6',
            'x-vercel-forwarded-for': '6.6.6.6',
          }),
        ),
      );
      await checkSubmission(contactForm(), { client: client() });
      // Without an `ip` the API uses the address the check came from.
      expect(sent()).not.toHaveProperty('ip');
      expect(sent().user_agent).toBe('Mozilla/5.0 (test)');
    });

    it('uses the headers Vercel overwrites when the app runs on Vercel', async () => {
      vi.stubEnv('VERCEL', '1');
      headersMock.mockImplementation(() =>
        Promise.resolve(
          new Headers({ 'x-forwarded-for': '203.0.113.7', 'x-real-ip': '203.0.113.7' }),
        ),
      );
      await checkSubmission(contactForm(), { client: client() });
      expect(sent().ip).toBe('203.0.113.7');
      expect(warn).not.toHaveBeenCalled();
    });

    it('says once that the IP is unknown, and not when it was a choice', async () => {
      vi.resetModules();
      const fresh = await import('../src/index');

      await fresh.checkSubmission(contactForm(), { client: client(), trustedProxy: 'none' });
      await fresh.checkSubmission(contactForm(), { client: client(), ip: null, userAgent: null });
      await fresh.checkSubmission(contactForm(), { client: client(), trustedProxy: 1 });
      expect(warn).not.toHaveBeenCalled();

      await fresh.checkSubmission(contactForm(), { client: client() });
      await fresh.checkSubmission(contactForm(), { client: client() });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('trustedProxy');
    });
  });

  describe('repeated fields', () => {
    it('rejects a form that repeats a checked field, without asking the API', async () => {
      const form = contactForm();
      form.append('message', 'Buy cheap pills');
      const result = await checkSubmission(form, { client: client() });
      expect(result).toMatchObject({ isSpam: true, failedOpen: false });
      expect(result.error?.code).toBe('invalid_field');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('per-call failOpen and timeoutMs', () => {
    const down = (): void => {
      fetchMock.mockImplementation(() => Promise.resolve(new Response('{}', { status: 503 })));
    };
    const stalled = (): void => {
      fetchMock.mockImplementation(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      );
    };

    it('fails closed on a 503 when the call says failOpen: false, on a shared client', async () => {
      down();
      const shared = client();
      await expect(
        checkSubmission(contactForm(), { client: shared, failOpen: false, ip: null }),
      ).rejects.toMatchObject({ code: 'http', status: 503 });
      // The shared client itself still fails open.
      await expect(
        checkSubmission(contactForm(), { client: shared, ip: null }),
      ).resolves.toMatchObject({ failedOpen: true, isSpam: false });
    });

    it('fails open when the call says failOpen: true on a client that fails closed', async () => {
      down();
      const result = await checkSubmission(contactForm(), {
        client: client({ failOpen: false }),
        failOpen: true,
        ip: null,
      });
      expect(result.failedOpen).toBe(true);
    });

    it('fails closed without a shared client too', async () => {
      down();
      await expect(
        checkSubmission(contactForm(), {
          apiKey: 'test-key',
          fetch: fetchMock,
          failOpen: false,
          ip: null,
        }),
      ).rejects.toMatchObject({ code: 'http', status: 503 });
    });

    it('applies the timeout of the call on a shared client', async () => {
      vi.useFakeTimers();
      try {
        stalled();
        const pending = checkSubmission(contactForm(), {
          client: client({ timeoutMs: 60000 }),
          timeoutMs: 40,
          ip: null,
        });
        await vi.advanceTimersByTimeAsync(40);
        const result = await pending;
        expect(result.error?.code).toBe('timeout');
        expect(result.error?.message).toContain('40 ms');
      } finally {
        vi.useRealTimers();
      }
    });

    it('applies both through createActiveLayer()', async () => {
      down();
      const activelayer = createActiveLayer({ client: client() });
      await expect(
        activelayer.checkSubmission(contactForm(), { failOpen: false, ip: null }),
      ).rejects.toMatchObject({ status: 503 });

      const bound = createActiveLayer({ apiKey: 'test-key', fetch: fetchMock, failOpen: false });
      await expect(bound.checkSubmission(contactForm(), { ip: null })).rejects.toMatchObject({
        status: 503,
      });
      await expect(
        bound.checkSubmission(contactForm(), { ip: null, failOpen: true }),
      ).resolves.toMatchObject({ failedOpen: true });

      vi.useFakeTimers();
      try {
        stalled();
        const pending = activelayer.checkSubmission(contactForm(), { timeoutMs: 25, ip: null });
        await vi.advanceTimersByTimeAsync(25);
        expect((await pending).error?.message).toContain('25 ms');
      } finally {
        vi.useRealTimers();
      }
    });

    it('applies both in a wrapped route handler', async () => {
      down();
      const handler = vi.fn(() => Response.json({ ok: true }));
      const post = (): Request =>
        new Request('https://example.com/api', { method: 'POST', body: contactForm() });

      const closed = withActiveLayer(handler, { client: client(), failOpen: false });
      await expect(closed(post(), undefined)).rejects.toMatchObject({ code: 'http', status: 503 });
      expect(handler).not.toHaveBeenCalled();

      const viaFactory = createActiveLayer({ client: client() }).withActiveLayer(handler, {
        failOpen: false,
      });
      await expect(viaFactory(post(), undefined)).rejects.toMatchObject({ status: 503 });
      expect(handler).not.toHaveBeenCalled();

      const open = withActiveLayer(handler, {
        client: client({ failOpen: false }),
        failOpen: true,
      });
      expect((await open(post(), undefined)).status).toBe(200);

      vi.useFakeTimers();
      try {
        stalled();
        const slow = withActiveLayer(handler, { client: client(), timeoutMs: 30, failOpen: false });
        const pending = slow(post(), undefined);
        const outcome = expect(pending).rejects.toMatchObject({ code: 'timeout' });
        await vi.advanceTimersByTimeAsync(30);
        await outcome;
      } finally {
        vi.useRealTimers();
      }
    });

    it('applies both in the Zod helpers', async () => {
      down();
      const schema = z.object({ email: z.string().email(), message: z.string().min(1) });
      const input = { email: 'jane@example.com', message: 'Hello' };
      await expect(
        schema
          .superRefine(notSpam({ client: client(), failOpen: false, ip: null }))
          .safeParseAsync(input),
      ).rejects.toMatchObject({ status: 503 });
      await expect(
        safeParseNotSpam(schema, input, { client: client(), failOpen: false, ip: null }),
      ).rejects.toMatchObject({ status: 503 });
    });
  });

  it('honours trustedProxy', async () => {
    await checkSubmission(contactForm(), { client: client(), trustedProxy: 'cloudflare' });
    expect(sent().ip).toBe('198.51.100.20');

    await checkSubmission(contactForm(), { client: client(), trustedProxy: 1 });
    expect(sent().ip).toBe('10.0.0.1');

    await checkSubmission(contactForm(), { client: client(), trustedProxy: 'none' });
    expect(sent()).not.toHaveProperty('ip');

    // A forged first entry is not what a proxy count reads.
    await checkSubmission(contactForm(), { client: client(), trustedProxy: 2 });
    expect(sent().ip).toBe('203.0.113.7');
  });

  it('does not call headers() when the IP address and user agent are given', async () => {
    await checkSubmission(contactForm(), {
      client: client(),
      ip: '203.0.113.99',
      userAgent: 'given',
    });
    expect(headersMock).not.toHaveBeenCalled();
    expect(sent()).toMatchObject({ ip: '203.0.113.99', user_agent: 'given' });
  });

  it('forwards the signal fields', async () => {
    const now = Date.now();
    await checkSubmission(
      contactForm({
        al_hp_email: '',
        activelayer_behavioral_signals: JSON.stringify({ form_submit: now, keypress_count: 5 }),
        activelayer_env_signals: JSON.stringify({ check_timestamp: now, webdriver: false }),
      }),
      { client: client(), expectSignals: true },
    );
    expect(sent().context).toMatchObject({
      honeypot_signals: { honeypot_filled: false },
      behavioral_signals: { keypress_count: 5 },
      environment_signals: { webdriver: false },
      signal_integrity: { honeypot: 'present', behavioral: 'ok', environment: 'ok' },
    });
  });

  it('reads the API key from ACTIVELAYER_API_KEY', async () => {
    vi.stubEnv('ACTIVELAYER_API_KEY', 'env-key');
    vi.stubGlobal('fetch', fetchMock);
    await checkSubmission(contactForm());
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer env-key');
    expect(headers['User-Agent']).toMatch(/^activelayer-js\/\S+ next\//);
  });

  it('fails open when the API is down', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
    const onError = vi.fn();
    const result = await checkSubmission(contactForm(), { client: client({ onError }) });
    expect(result).toMatchObject({ isSpam: false, failedOpen: true });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('fails open without an API key', async () => {
    vi.stubEnv('ACTIVELAYER_API_KEY', '');
    const result = await checkSubmission(contactForm(), { fetch: fetchMock });
    expect(result).toMatchObject({ isSpam: false, failedOpen: true });
    expect(result.error?.code).toBe('missing_api_key');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('withActiveLayer', () => {
  const options = { fields: { email: 'email', message: 'message' }, type: 'form' as const };

  function post(body: BodyInit, headers: Record<string, string> = {}): Request {
    return new Request('https://example.com/api/contact', {
      method: 'POST',
      body,
      headers: { 'user-agent': 'UA', 'x-forwarded-for': '203.0.113.7', ...headers },
    });
  }

  it('checks a form post and hands the unread request to the handler', async () => {
    const handler = vi.fn(async (request: Request, _context: unknown, _result: unknown) => {
      const data = await request.formData();
      return Response.json({ email: data.get('email') });
    });
    const route = withActiveLayer(handler, { ...options, client: client(), trustedProxy: 1 });

    const response = await route(post(contactForm()), { params: {} });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ email: 'jane@example.com' });
    expect(handler.mock.calls[0]?.[2]).toMatchObject({ isSpam: false, detectionId: 'det_1' });
    expect(sent()).toMatchObject({
      email: 'jane@example.com',
      ip: '203.0.113.7',
      user_agent: 'UA',
    });
    // Route Handlers get their headers from the request, not from next/headers.
    expect(headersMock).not.toHaveBeenCalled();
  });

  it('checks a JSON post', async () => {
    const handler = vi.fn(async (request: Request) => Response.json(await request.json()));
    const route = withActiveLayer(handler, { ...options, client: client() });

    const response = await route(
      post(JSON.stringify({ email: 'a@b.co', message: 'Hi' }), {
        'content-type': 'application/json',
      }),
      undefined,
    );

    expect(await response.json()).toEqual({ email: 'a@b.co', message: 'Hi' });
    expect(sent()).toMatchObject({ email: 'a@b.co', message: 'Hi' });
  });

  it('answers spam with 422 and does not call the handler', async () => {
    verdict.is_spam = true;
    const handler = vi.fn(() => Response.json({ ok: true }));
    const route = withActiveLayer(handler, { ...options, client: client() });

    const response = await route(post(contactForm()), undefined);

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: 'spam_detected' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('lets you build the spam response', async () => {
    verdict.is_spam = true;
    const route = withActiveLayer(() => Response.json({ ok: true }), {
      ...options,
      client: client(),
      onSpam: (_request, result) => new Response(`blocked ${result.detectionId}`, { status: 403 }),
    });
    const response = await route(post(contactForm()), undefined);
    expect(response.status).toBe(403);
    expect(await response.text()).toBe('blocked det_1');
  });

  it('with block: false always calls the handler', async () => {
    verdict.is_spam = true;
    const handler = vi.fn((_request: Request, _context: unknown, result: unknown) =>
      Response.json(result),
    );
    const route = withActiveLayer(handler, { ...options, client: client(), block: false });
    const response = await route(post(contactForm()), undefined);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ isSpam: true });
  });

  it('calls the handler when the API is down', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
    const handler = vi.fn((_request: Request, _context: unknown, result: unknown) =>
      Response.json(result),
    );
    const route = withActiveLayer(handler, { ...options, client: client() });
    const response = await route(post(contactForm()), undefined);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ isSpam: false, failedOpen: true });
  });

  it('passes requests without a form or JSON body straight through', async () => {
    const handler = vi.fn((_request: Request, _context: unknown, result: unknown) =>
      Response.json({ result }),
    );
    const route = withActiveLayer(handler, { ...options, client: client() });

    const get = await route(new Request('https://example.com/api/contact'), undefined);
    expect(await get.json()).toEqual({ result: null });

    const text = await route(post('plain text', { 'content-type': 'text/plain' }), undefined);
    expect(await text.json()).toEqual({ result: null });

    const broken = await route(
      post('{not json', { 'content-type': 'application/json' }),
      undefined,
    );
    expect(await broken.json()).toEqual({ result: null });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('withActiveLayer types', () => {
  it('accepts a handler typed with NextRequest and a params context', () => {
    type Context = { params: Promise<{ id: string }> };
    const route = withActiveLayer(async (request: NextRequest, context: Context, check) => {
      const { id } = await context.params;
      return Response.json({ id, path: request.nextUrl.pathname, spam: check?.isSpam ?? null });
    });
    const typed: (request: NextRequest, context: Context) => Response | Promise<Response> = route;
    expect(typeof typed).toBe('function');
  });
});

describe('notSpam', () => {
  const shape = { email: z.string().email(), message: z.string().min(1) };

  it('adds a form-level issue for spam', async () => {
    verdict.is_spam = true;
    const schema = z
      .object(shape)
      .superRefine(notSpam({ client: client(), type: 'form', trustedProxy: 2 }));

    const parsed = await schema.safeParseAsync({ email: 'jane@example.com', message: 'Buy now' });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues).toHaveLength(1);
    expect(parsed.error?.issues[0]).toMatchObject({ code: 'custom', path: [] });
    expect(sent()).toMatchObject({
      email: 'jane@example.com',
      message: 'Buy now',
      ip: '203.0.113.7',
      user_agent: 'Mozilla/5.0 (test)',
    });
  });

  it('passes clean submissions and reports the result', async () => {
    const onResult = vi.fn();
    const schema = z.object(shape).superRefine(notSpam({ client: client(), onResult }));
    const parsed = await schema.safeParseAsync({ email: 'jane@example.com', message: 'Hello' });
    expect(parsed.success).toBe(true);
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ detectionId: 'det_1' }));
  });

  it('accepts a custom message and path', async () => {
    verdict.is_spam = true;
    const schema = z
      .object(shape)
      .superRefine(notSpam({ client: client(), message: 'Nope', path: ['message'] }));
    const parsed = await schema.safeParseAsync({ email: 'jane@example.com', message: 'x' });
    expect(parsed.error?.issues[0]).toMatchObject({ message: 'Nope', path: ['message'] });
  });

  it('does not call the API when the fields are invalid', async () => {
    const schema = z.object(shape).superRefine(notSpam({ client: client() }));
    const parsed = await schema.safeParseAsync({ email: 'not-an-email', message: '' });
    expect(parsed.success).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the signals from the raw form data, which the schema strips', async () => {
    const formData = contactForm({ al_hp_email: 'bot@example.com' });
    const schema = z.object(shape).superRefine(notSpam({ client: client(), formData }));

    await schema.safeParseAsync(Object.fromEntries(formData));

    expect(sent().context).toMatchObject({
      honeypot_signals: { honeypot_filled: true, honeypot_value: 'bot@example.com' },
    });
  });

  it('passes when the API is down', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
    const schema = z.object(shape).superRefine(notSpam({ client: client() }));
    const parsed = await schema.safeParseAsync({ email: 'jane@example.com', message: 'Hello' });
    expect(parsed.success).toBe(true);
  });

  it('works with Zod 3', async () => {
    verdict.is_spam = true;
    const schema = z3
      .object({ email: z3.string().email(), message: z3.string().min(1) })
      .superRefine(notSpam({ client: client() }));
    const parsed = await schema.safeParseAsync({ email: 'jane@example.com', message: 'Buy now' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({ code: 'custom' });
  });
});

describe('createActiveLayer', () => {
  it('binds the settings to every helper', async () => {
    const activelayer = createActiveLayer({ client: client(), trustedProxy: 'cloudflare' });

    await activelayer.checkSubmission(contactForm());
    expect(sent().ip).toBe('198.51.100.20');

    // A per-call option still wins.
    await activelayer.checkSubmission(contactForm(), { trustedProxy: 1 });
    expect(sent().ip).toBe('10.0.0.1');

    const route = activelayer.withActiveLayer(() => Response.json({ ok: true }));
    const response = await route(
      new Request('https://example.com/api', {
        method: 'POST',
        body: contactForm(),
        headers: { 'cf-connecting-ip': '198.51.100.21', 'x-forwarded-for': '6.6.6.6' },
      }),
      undefined,
    );
    expect(response.status).toBe(200);
    expect(sent().ip).toBe('198.51.100.21');
  });
});

describe('withActiveLayer and repeated fields', () => {
  it('answers 422 before the handler can read a different value than was checked', async () => {
    const handler = vi.fn(() => Response.json({ ok: true }));
    const route = withActiveLayer(handler, { client: client() });

    // The check would read the first value; Object.fromEntries() keeps the last.
    const body = new URLSearchParams();
    body.append('email', 'jane@example.com');
    body.append('message', 'A harmless hello');
    body.append('message', 'Buy cheap pills');

    const response = await route(
      new Request('https://example.com/api', {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      }),
      undefined,
    );

    expect(response.status).toBe(422);
    expect(handler).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hands the reason to onSpam, and to the handler with block: false', async () => {
    const body = (): FormData => {
      const form = contactForm();
      form.append('email', 'second@example.com');
      return form;
    };
    const post = (): Request =>
      new Request('https://example.com/api', { method: 'POST', body: body() });

    const onSpam = vi.fn(
      (_request: Request, _result: CheckResult) => new Response('no', { status: 400 }),
    );
    const blocked = withActiveLayer(() => Response.json({}), { client: client(), onSpam });
    expect((await blocked(post(), undefined)).status).toBe(400);
    expect(onSpam.mock.calls[0]?.[1]).toMatchObject({ error: { code: 'invalid_field' } });

    const handler = vi.fn((_request: Request, _context: unknown, check: unknown) =>
      Response.json({ check }),
    );
    const passed = withActiveLayer(handler, { client: client(), block: false });
    await passed(post(), undefined);
    expect(handler.mock.calls[0]?.[2]).toMatchObject({ isSpam: true, failedOpen: false });
  });

  it('rejects a JSON body whose checked field is a list', async () => {
    const route = withActiveLayer(() => Response.json({ ok: true }), { client: client() });
    const response = await route(
      new Request('https://example.com/api', {
        method: 'POST',
        body: JSON.stringify({ email: 'jane@example.com', message: ['one', 'two'] }),
        headers: { 'content-type': 'application/json' },
      }),
      undefined,
    );
    expect(response.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('validation before the check', () => {
  const invalid = { email: 'not-an-email', message: 'Hello' };
  const valid = { email: 'jane@example.com', message: 'Hello' };

  describe('notSpam() in superRefine', () => {
    it('Zod 4: does not spend a check on invalid input', async () => {
      const schema = z
        .object({ email: z.string().email(), message: z.string().min(1) })
        .superRefine(notSpam({ client: client(), ip: null }));
      expect((await schema.safeParseAsync(invalid)).success).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('Zod 3: runs the refinement on invalid input, which is why safeParseNotSpam() exists', async () => {
      const schema = z3
        .object({ email: z3.string().email(), message: z3.string().min(1) })
        .superRefine(notSpam({ client: client(), ip: null }));
      expect((await schema.safeParseAsync(invalid)).success).toBe(false);
      // Zod 3 gives a refinement no way to see the earlier issue.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('safeParseNotSpam()', () => {
    type Fields = { email: string; message: string };
    type Failure = { issues: { path: PropertyKey[] }[] };
    const zod3 = z3.object({ email: z3.string().email(), message: z3.string().min(1) });
    const zod4 = z.object({ email: z.string().email(), message: z.string().min(1) });

    // Each call also proves that the schema of that Zod version fits the type.
    suite('Zod 3', zod3);
    suite('Zod 4', zod4);

    function suite(version: string, schema: SafeParseSchemaLike<Fields, Failure>): void {
      describe(version, () => {
        it('does not spend a check on invalid input', async () => {
          const parsed = await safeParseNotSpam(schema, invalid, { client: client(), ip: null });
          expect(parsed.success).toBe(false);
          expect(parsed.spam).toBe(false);
          expect(parsed.result).toBeNull();
          if (!parsed.success && !parsed.spam) {
            expect(parsed.error.issues[0]?.path).toEqual(['email']);
          }
          expect(fetchMock).not.toHaveBeenCalled();
        });

        it('checks valid input once and returns the parsed data', async () => {
          const onResult = vi.fn();
          const parsed = await safeParseNotSpam(schema, valid, {
            client: client(),
            ip: null,
            type: 'form',
            onResult,
          });
          expect(parsed.success).toBe(true);
          if (parsed.success) {
            const email: string = parsed.data.email;
            expect(email).toBe('jane@example.com');
            expect(parsed.result.detectionId).toBe('det_1');
          }
          expect(fetchMock).toHaveBeenCalledTimes(1);
          expect(sent()).toMatchObject({ email: 'jane@example.com', message: 'Hello' });
          expect(onResult).toHaveBeenCalledTimes(1);
        });

        it('reports spam with a message', async () => {
          verdict.is_spam = true;
          const parsed = await safeParseNotSpam(schema, valid, {
            client: client(),
            ip: null,
            message: 'Nope',
          });
          expect(parsed).toMatchObject({ success: false, spam: true, message: 'Nope' });
          expect(parsed.result?.detectionId).toBe('det_1');
        });

        it('reads the signals from the raw form data', async () => {
          const formData = contactForm({ al_hp_email: 'bot@example.com' });
          await safeParseNotSpam(schema, Object.fromEntries(formData), {
            client: client(),
            ip: null,
            formData,
          });
          expect(sent().context).toMatchObject({ honeypot_signals: { honeypot_filled: true } });
        });
      });
    }

    it('keeps the error type of the schema', async () => {
      const parsed = await safeParseNotSpam(zod4, invalid, { client: client(), ip: null });
      if (!parsed.success && !parsed.spam) {
        expect(z.flattenError(parsed.error).fieldErrors.email).toHaveLength(1);
      }
      const parsed3 = await safeParseNotSpam(zod3, invalid, { client: client(), ip: null });
      if (!parsed3.success && !parsed3.spam) {
        expect(parsed3.error.flatten().fieldErrors.email).toHaveLength(1);
      }
      expect.assertions(2);
    });

    it('is bound by createActiveLayer()', async () => {
      const activelayer = createActiveLayer({ client: client(), trustedProxy: 'cloudflare' });
      const parsed = await activelayer.safeParseNotSpam(zod4, valid);
      expect(parsed.success).toBe(true);
      expect(sent().ip).toBe('198.51.100.20');
    });
  });
});

describe('Zod helpers and repeated fields in the raw form data', () => {
  const schema = z.object({
    email: z.string().email(),
    name: z.string().optional(),
    message: z.string().min(1),
  });
  const schema3 = z3.object({
    email: z3.string().email(),
    name: z3.string().optional(),
    message: z3.string().min(1),
  });

  /** A form in which one field arrives twice. Object.fromEntries() keeps only the last value. */
  function repeating(field: 'email' | 'name' | 'message'): FormData {
    const form = contactForm();
    form.append(field, field === 'email' ? 'second@example.com' : 'Buy cheap pills');
    return form;
  }

  for (const field of ['email', 'name', 'message'] as const) {
    it(`safeParseNotSpam() rejects a repeated ${field} without asking the API`, async () => {
      const formData = repeating(field);
      const input = Object.fromEntries(formData);
      // The parsed data looks perfectly ordinary.
      expect(schema.safeParse(input).success).toBe(true);

      const options = { client: client(), ip: null, formData };
      for (const parsed of [
        await safeParseNotSpam(schema, input, options),
        await safeParseNotSpam(schema3, input, options),
      ]) {
        expect(parsed).toMatchObject({ success: false, spam: true });
        expect(parsed.result).toMatchObject({ isSpam: true, failedOpen: false });
        expect(parsed.result?.error?.code).toBe('invalid_field');
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it(`notSpam() rejects a repeated ${field} without asking the API`, async () => {
      const formData = repeating(field);
      const onResult = vi.fn();
      const parsed = await schema
        .superRefine(notSpam({ client: client(), ip: null, formData, onResult }))
        .safeParseAsync(Object.fromEntries(formData));

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues).toHaveLength(1);
      expect(parsed.error?.issues[0]).toMatchObject({ code: 'custom', path: [] });
      expect(onResult.mock.calls[0]?.[0]).toMatchObject({ error: { code: 'invalid_field' } });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  }

  it('applies the same rule as withActiveLayer() to the same form', async () => {
    const route = withActiveLayer(() => Response.json({ ok: true }), { client: client() });
    const response = await route(
      new Request('https://example.com/api', { method: 'POST', body: repeating('message') }),
      undefined,
    );
    const formData = repeating('message');
    const parsed = await safeParseNotSpam(schema, Object.fromEntries(formData), {
      client: client(),
      ip: null,
      formData,
    });
    expect(response.status).toBe(422);
    expect(parsed.success).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('follows the field map, and lets fields that are not checked repeat', async () => {
    const formData = new FormData();
    formData.set('contact', 'jane@example.com');
    formData.set('body', 'Hello');
    formData.append('topic', 'a');
    formData.append('topic', 'b');
    const mapped = z.object({ contact: z.string().email(), body: z.string() });
    const options = {
      client: client(),
      ip: null,
      formData,
      fields: { email: 'contact', message: 'body', name: false as const },
    };

    const clean = await safeParseNotSpam(mapped, Object.fromEntries(formData), options);
    expect(clean.success).toBe(true);
    expect(sent()).toMatchObject({ email: 'jane@example.com', message: 'Hello' });

    formData.append('body', 'Buy cheap pills');
    fetchMock.mockClear();
    const repeated = await safeParseNotSpam(mapped, Object.fromEntries(formData), options);
    expect(repeated).toMatchObject({ success: false, spam: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects it whether the call fails open or closed', async () => {
    const formData = repeating('message');
    const parsed = await safeParseNotSpam(schema, Object.fromEntries(formData), {
      client: client(),
      ip: null,
      formData,
      failOpen: false,
    });
    expect(parsed).toMatchObject({ success: false, spam: true });
  });

  it('uses a FormData input as the raw submission when no formData option is given', async () => {
    const formData = repeating('message');
    const fromForm = {
      safeParseAsync: (input: unknown) =>
        schema.safeParseAsync(Object.fromEntries(input as FormData)),
    };
    const parsed = await safeParseNotSpam(fromForm, formData, { client: client(), ip: null });
    expect(parsed).toMatchObject({ success: false, spam: true });
    expect(fetchMock).not.toHaveBeenCalled();

    // The signals are read from it too.
    const clean = contactForm({ al_hp_email: 'bot@example.com' });
    await safeParseNotSpam(fromForm, clean, { client: client(), ip: null });
    expect(sent().context).toMatchObject({ honeypot_signals: { honeypot_filled: true } });
  });

  it('still checks an ordinary form once, with the parsed values', async () => {
    const formData = contactForm();
    const trimming = z.object({ email: z.string().trim().email(), message: z.string().trim() });
    formData.set('message', '  Hello  ');
    const parsed = await safeParseNotSpam(trimming, Object.fromEntries(formData), {
      client: client(),
      ip: null,
      formData,
    });
    expect(parsed.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent().message).toBe('Hello');
  });
});
