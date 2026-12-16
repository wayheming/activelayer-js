import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActiveLayer, ActiveLayerError, DEFAULT_BASE_URL, createClient } from '../src/index';

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function mockFetch(
  impl: (url: string, init: RequestInit) => Response | Promise<Response>,
): FetchMock {
  return vi.fn<typeof fetch>((url, init) => Promise.resolve(impl(String(url), init ?? {})));
}

function lastCall(fetchMock: FetchMock): {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
} {
  const call = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
  if (!call) {
    throw new Error('fetch was not called');
  }
  const init = call[1] ?? {};
  return {
    url: String(call[0]),
    init,
    body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
  };
}

const verdict = { is_spam: false, detection_id: 'det_1', execution_time: 12.5 };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('check', () => {
  it('posts to /check with a Bearer key and maps the response', async () => {
    const fetchMock = mockFetch(() => json({ ...verdict, is_spam: true }));
    const client = createClient({ apiKey: 'test-key', fetch: fetchMock });

    const result = await client.check({
      message: 'Hello',
      email: 'jane@example.com',
      name: 'Jane',
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0',
      context: { formId: 'contact' },
    });

    expect(result).toEqual({
      isSpam: true,
      detectionId: 'det_1',
      executionTime: 12.5,
      failedOpen: false,
    });

    const { url, init, body } = lastCall(fetchMock);
    expect(url).toBe(`${DEFAULT_BASE_URL}/check`);
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-key');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['User-Agent']).toMatch(/^activelayer-js\//);
    expect(body).toMatchObject({
      data_type: 'form',
      message: 'Hello',
      email: 'jane@example.com',
      name: 'Jane',
      ip: '203.0.113.7',
      user_agent: 'Mozilla/5.0',
      context: { form_id: 'contact' },
    });
    expect(typeof body.timestamp).toBe('number');
  });

  it('sends comments to /check-comment', async () => {
    const fetchMock = mockFetch(() => json(verdict));
    const client = createClient({ apiKey: 'k', fetch: fetchMock });

    await client.check({ type: 'comment', message: 'Nice post' });
    expect(lastCall(fetchMock).url).toBe(`${DEFAULT_BASE_URL}/check-comment`);
    expect(lastCall(fetchMock).body.data_type).toBe('comment');

    await client.checkComment({ message: 'Nice post', context: { postId: 42 } });
    expect(lastCall(fetchMock).url).toBe(`${DEFAULT_BASE_URL}/check-comment`);
    expect(lastCall(fetchMock).body.context).toEqual({ post_id: '42' });

    await client.check({ type: 'review', message: 'Great' });
    expect(lastCall(fetchMock).url).toBe(`${DEFAULT_BASE_URL}/check`);
  });

  it('reads the key and base URL from the environment', async () => {
    vi.stubEnv('ACTIVELAYER_API_KEY', 'env-key');
    vi.stubEnv('ACTIVELAYER_API_URL', 'https://api.example.test/api/v1/');
    const fetchMock = mockFetch(() => json(verdict));

    await new ActiveLayer({ fetch: fetchMock }).check({ message: 'x' });

    const { url, init } = lastCall(fetchMock);
    expect(url).toBe('https://api.example.test/api/v1/check');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer env-key');
  });

  it('refuses to run in a browser, where the key would leak', () => {
    vi.stubGlobal('window', { document: {} });
    try {
      expect(() => createClient({ apiKey: 'k' })).toThrow(/must run on the server/);
      expect(() => createClient({ apiKey: 'k', dangerouslyAllowBrowser: true })).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('fail open (default)', () => {
  const failures: Array<[string, () => FetchMock, string, number | undefined]> = [
    [
      'a network error',
      () => vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed'))),
      'network',
      undefined,
    ],
    ['a 500', () => mockFetch(() => json({ message: 'Server Error' }, 500)), 'http', 500],
    ['a 401', () => mockFetch(() => json({ error: 'Unauthorized' }, 401)), 'http', 401],
    ['a 422', () => mockFetch(() => json({ error: 'Validation failed' }, 422)), 'http', 422],
    ['a 429', () => mockFetch(() => json({ message: 'Too Many Requests' }, 429)), 'http', 429],
    [
      'an HTML error page',
      () => mockFetch(() => new Response('<html>Bad gateway</html>', { status: 502 })),
      'http',
      502,
    ],
    [
      'a 200 that is not JSON',
      () => mockFetch(() => new Response('<html>ok</html>', { status: 200 })),
      'invalid_response',
      200,
    ],
    [
      'a 200 without a verdict',
      () => mockFetch(() => json({ detection_id: 'x' })),
      'invalid_response',
      undefined,
    ],
    [
      'a verdict that is not a boolean',
      () => mockFetch(() => json({ is_spam: 'yes' })),
      'invalid_response',
      undefined,
    ],
    [
      'an empty 200',
      () => mockFetch(() => new Response('', { status: 200 })),
      'invalid_response',
      undefined,
    ],
  ];

  for (const [name, makeFetch, code, status] of failures) {
    it(`lets the submission through on ${name}`, async () => {
      const onError = vi.fn();
      const client = createClient({ apiKey: 'k', fetch: makeFetch(), onError });

      const result = await client.check({ message: 'Hello' });

      expect(result.isSpam).toBe(false);
      expect(result.detectionId).toBeNull();
      expect(result.failedOpen).toBe(true);
      expect(result.error).toBeInstanceOf(ActiveLayerError);
      expect(result.error?.code).toBe(code);
      if (status !== undefined) {
        expect(result.error?.status).toBe(status);
      }
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(result.error);
    });
  }

  it('lets the submission through when no API key is configured, without calling the API', async () => {
    vi.stubEnv('ACTIVELAYER_API_KEY', '');
    const fetchMock = mockFetch(() => json(verdict));
    const result = await createClient({ fetch: fetchMock }).check({ message: 'Hello' });

    expect(result.failedOpen).toBe(true);
    expect(result.error?.code).toBe('missing_api_key');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives up after the timeout (2 s by default) and lets the submission through', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('This operation was aborted', 'AbortError')),
          );
        }),
    );
    const client = createClient({ apiKey: 'k', fetch: fetchMock });

    const pending = client.check({ message: 'Hello' });
    await vi.advanceTimersByTimeAsync(1999);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;
    expect(result.failedOpen).toBe(true);
    expect(result.error?.code).toBe('timeout');
  });

  it('honours a custom timeout', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const client = createClient({ apiKey: 'k', fetch: fetchMock, timeoutMs: 50 });
    const pending = client.check({ message: 'Hello' });
    await vi.advanceTimersByTimeAsync(50);
    expect((await pending).error?.code).toBe('timeout');
  });

  it('survives an onError callback that throws', async () => {
    const client = createClient({
      apiKey: 'k',
      fetch: mockFetch(() => json({}, 500)),
      onError: () => {
        throw new Error('logger down');
      },
    });
    await expect(client.check({ message: 'x' })).resolves.toMatchObject({ failedOpen: true });
  });

  it('survives an async onError callback that rejects', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const onError = vi.fn(async () => {
        throw new Error('logger down');
      });
      const client = createClient({ apiKey: 'k', fetch: mockFetch(() => json({}, 500)), onError });

      await expect(client.check({ message: 'x' })).resolves.toMatchObject({ failedOpen: true });
      await expect(client.feedback({ detectionId: 'd', isSpam: true })).resolves.toMatchObject({
        ok: false,
      });
      // Give an unhandled rejection the chance to be reported.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(onError).toHaveBeenCalledTimes(2);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('survives an onError callback that returns a broken thenable', async () => {
    const client = createClient({
      apiKey: 'k',
      fetch: mockFetch(() => json({}, 500)),
      onError: () => ({
        then() {
          throw new Error('not a real promise');
        },
      }),
    });
    await expect(client.check({ message: 'x' })).resolves.toMatchObject({ failedOpen: true });
  });

  it('fails open on an invalid submission type instead of throwing', async () => {
    const fetchMock = mockFetch(() => json(verdict));
    const result = await createClient({ apiKey: 'k', fetch: fetchMock }).check({
      type: 'order' as never,
      message: 'x',
    });
    expect(result.failedOpen).toBe(true);
    expect(result.error?.code).toBe('invalid_request');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fail closed (failOpen: false)', () => {
  it('throws an ActiveLayerError', async () => {
    const client = createClient({
      apiKey: 'k',
      failOpen: false,
      fetch: mockFetch(() => json({ message: 'Server Error' }, 503)),
    });
    await expect(client.check({ message: 'x' })).rejects.toMatchObject({
      name: 'ActiveLayerError',
      code: 'http',
      status: 503,
    });
  });

  it('can be chosen per call', async () => {
    const client = createClient({ apiKey: 'k', fetch: mockFetch(() => json({}, 500)) });
    await expect(client.check({ message: 'x' }, { failOpen: false })).rejects.toBeInstanceOf(
      ActiveLayerError,
    );
    await expect(client.check({ message: 'x' })).resolves.toMatchObject({ failedOpen: true });
  });
});

describe('feedback', () => {
  it('posts the detection id and the right verdict', async () => {
    const fetchMock = mockFetch(() => json({ message: 'Feedback recorded' }));
    const client = createClient({ apiKey: 'k', fetch: fetchMock });

    const result = await client.feedback({ detectionId: 'det_1', isSpam: false });

    expect(result).toEqual({ ok: true, message: 'Feedback recorded' });
    const { url, body } = lastCall(fetchMock);
    expect(url).toBe(`${DEFAULT_BASE_URL}/feedback`);
    expect(body).toEqual({ detection_id: 'det_1', is_spam: false });
  });

  it('does not throw on failure or bad input', async () => {
    const fetchMock = mockFetch(() => json({}, 500));
    const client = createClient({ apiKey: 'k', fetch: fetchMock });

    expect(await client.feedback({ detectionId: 'det_1', isSpam: true })).toMatchObject({
      ok: false,
      error: { code: 'http' },
    });
    expect(await client.feedback({ detectionId: '', isSpam: true })).toMatchObject({
      ok: false,
      error: { code: 'invalid_request' },
    });
  });
});

describe('verify', () => {
  it('reports a valid key', async () => {
    const fetchMock = mockFetch(() => json({ valid: true }));
    const result = await createClient({ apiKey: 'k', fetch: fetchMock }).verify();

    expect(result).toEqual({ valid: true, data: { valid: true } });
    const { url, init } = lastCall(fetchMock);
    expect(url).toBe(`${DEFAULT_BASE_URL}/verify`);
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
  });

  it('reports a rejected key without throwing, even when failing closed', async () => {
    const client = createClient({
      apiKey: 'bad',
      failOpen: false,
      fetch: mockFetch(() => json({ error: 'Unauthorized' }, 401)),
    });
    await expect(client.verify()).resolves.toMatchObject({ valid: false, error: { status: 401 } });
  });
});

describe('checkSubmission', () => {
  it('reads the mapped fields and the signal fields from form data', async () => {
    const fetchMock = mockFetch(() => json(verdict));
    const client = createClient({ apiKey: 'k', fetch: fetchMock });

    const form = new FormData();
    form.set('first', 'Jane');
    form.set('last', 'Doe');
    form.set('mail', 'jane@example.com');
    form.set('subject', 'Quote');
    form.set('body', 'Please send a quote.');
    form.set('al_hp_email', '');

    await client.checkSubmission(form, {
      fields: { name: ['first', 'last'], email: 'mail', message: ['subject', 'body'] },
      type: 'form',
      ip: '198.51.100.4',
      userAgent: 'UA',
      formId: 'quote',
      formName: 'Quote request',
    });

    expect(lastCall(fetchMock).body).toMatchObject({
      data_type: 'form',
      name: 'Jane Doe',
      email: 'jane@example.com',
      message: 'Quote\n\nPlease send a quote.',
      ip: '198.51.100.4',
      user_agent: 'UA',
      context: {
        form_id: 'quote',
        form_name: 'Quote request',
        honeypot_signals: { honeypot_filled: false, honeypot_value: '' },
        signal_integrity: { honeypot: 'present' },
      },
    });
  });
});

describe('timeout over the whole exchange', () => {
  let server: Server | undefined;

  afterEach(async () => {
    const running = server;
    server = undefined;
    if (running) {
      running.closeAllConnections();
      await new Promise((resolve) => running.close(resolve));
    }
  });

  /** A local server that sends the headers and the start of a body, then stalls. */
  async function stallingServer(): Promise<string> {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"is_spam":');
      // Never ends the response.
    });
    const running = server;
    await new Promise<void>((resolve) => running.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(running.address() as AddressInfo).port}`;
  }

  it('times out with the native fetch when the response body stalls', async () => {
    // The real fetch of Node.js, against a server on this machine.
    vi.unstubAllGlobals();
    const baseUrl = await stallingServer();
    const client = createClient({ apiKey: 'k', baseUrl, timeoutMs: 150 });

    const started = Date.now();
    const result = await client.check({ message: 'Hello' });
    const elapsed = Date.now() - started;

    expect(result.failedOpen).toBe(true);
    expect(result.error?.code).toBe('timeout');
    expect(elapsed).toBeGreaterThanOrEqual(140);
    expect(elapsed).toBeLessThan(1500);

    await expect(
      client.check({ message: 'Hello' }, { failOpen: false, timeoutMs: 100 }),
    ).rejects.toMatchObject({ code: 'timeout' });
  });

  it('times out on a stalled body even when the fetch implementation ignores the abort signal', async () => {
    vi.useFakeTimers();
    const stalled = {
      ok: true,
      status: 200,
      statusText: 'OK',
      text: () => new Promise<string>(() => {}),
    } as unknown as Response;
    const client = createClient({ apiKey: 'k', fetch: mockFetch(() => stalled), timeoutMs: 300 });

    const pending = client.check({ message: 'Hello' });
    await vi.advanceTimersByTimeAsync(300);
    const result = await pending;
    expect(result.failedOpen).toBe(true);
    expect(result.error?.code).toBe('timeout');
  });

  it('times out when the fetch implementation never settles', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    const client = createClient({ apiKey: 'k', fetch: fetchMock, timeoutMs: 300 });
    const pending = client.check({ message: 'Hello' });
    await vi.advanceTimersByTimeAsync(300);
    expect((await pending).error?.code).toBe('timeout');
  });

  it('reports a body that breaks off as a network error', async () => {
    const broken = {
      ok: true,
      status: 200,
      statusText: 'OK',
      text: () => Promise.reject(new TypeError('terminated')),
    } as unknown as Response;
    const client = createClient({ apiKey: 'k', fetch: mockFetch(() => broken) });
    const result = await client.check({ message: 'Hello' });
    expect(result.failedOpen).toBe(true);
    expect(result.error?.code).toBe('network');
  });
});

describe('repeated fields', () => {
  function form(): FormData {
    const data = new FormData();
    data.append('email', 'jane@example.com');
    data.append('message', 'A harmless hello');
    data.append('message', 'Buy cheap pills');
    return data;
  }

  it('rejects the submission without asking the API', async () => {
    const fetchMock = mockFetch(() => json(verdict));
    const onError = vi.fn();
    const client = createClient({ apiKey: 'k', fetch: fetchMock, onError });

    const result = await client.checkSubmission(form());

    expect(result).toMatchObject({ isSpam: true, failedOpen: false, detectionId: null });
    expect(result.error?.code).toBe('invalid_field');
    expect(result.error?.message).toContain('"message"');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('rejects it whether the client fails open or closed', async () => {
    const fetchMock = mockFetch(() => json(verdict));
    const closed = createClient({ apiKey: 'k', fetch: fetchMock, failOpen: false });
    await expect(closed.checkSubmission(form())).resolves.toMatchObject({ isSpam: true });
    // Not even a missing key lets it through.
    await expect(createClient({ fetch: fetchMock }).checkSubmission(form())).resolves.toMatchObject(
      { isSpam: true, failedOpen: false },
    );
  });

  it('rejects a list from a body parser and a repeated signal field', async () => {
    const fetchMock = mockFetch(() => json(verdict));
    const client = createClient({ apiKey: 'k', fetch: fetchMock });

    await expect(
      client.checkSubmission({ email: 'jane@example.com', message: ['one', 'two'] }),
    ).resolves.toMatchObject({ isSpam: true, failedOpen: false });

    const signals = new FormData();
    signals.append('message', 'Hello');
    signals.append('al_hp_email', '');
    signals.append('al_hp_email', 'bot@example.com');
    await expect(client.checkSubmission(signals)).resolves.toMatchObject({
      isSpam: true,
      failedOpen: false,
    });
    await expect(client.check({ message: 'Hello', signals })).resolves.toMatchObject({
      isSpam: true,
      failedOpen: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks a submission whose repeated field is not a checked one', async () => {
    const fetchMock = mockFetch(() => json(verdict));
    const data = new FormData();
    data.append('message', 'Hello');
    data.append('topic', 'a');
    data.append('topic', 'b');
    const result = await createClient({ apiKey: 'k', fetch: fetchMock }).checkSubmission(data);
    expect(result.isSpam).toBe(false);
    expect(lastCall(fetchMock).body.message).toBe('Hello');
  });

  it('reads the signals from another source when told to', async () => {
    const fetchMock = mockFetch(() => json(verdict));
    const raw = new FormData();
    raw.set('al_hp_email', 'bot@example.com');
    await createClient({ apiKey: 'k', fetch: fetchMock }).checkSubmission(
      { message: 'Hello' },
      { signals: raw },
    );
    expect(lastCall(fetchMock).body.context).toMatchObject({
      honeypot_signals: { honeypot_filled: true },
    });
  });
});
