import { ActiveLayer } from '@activelayer/core';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { z as z3 } from 'zod/v3';
import { checkSubmission, createActiveLayer, notSpam, withActiveLayer } from '../src/index';

const headersMock = vi.hoisted(() => vi.fn());
vi.mock('next/headers', () => ({ headers: headersMock }));

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

let fetchMock: FetchMock;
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
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('checkSubmission', () => {
  it('reads the IP address and user agent from headers()', async () => {
    const result = await checkSubmission(contactForm(), {
      client: client(),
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
    await checkSubmission(contactForm(), { client: client() });
    expect(sent()).toMatchObject({ ip: '203.0.113.14', user_agent: 'UA14' });
  });

  it('honours trustedProxy', async () => {
    await checkSubmission(contactForm(), { client: client(), trustedProxy: 'cloudflare' });
    expect(sent().ip).toBe('198.51.100.20');

    await checkSubmission(contactForm(), { client: client(), trustedProxy: 1 });
    expect(sent().ip).toBe('10.0.0.1');

    await checkSubmission(contactForm(), { client: client(), trustedProxy: 'none' });
    expect(sent()).not.toHaveProperty('ip');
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
    const route = withActiveLayer(handler, { ...options, client: client() });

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
    const schema = z.object(shape).superRefine(notSpam({ client: client(), type: 'form' }));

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
