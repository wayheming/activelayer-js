import fastifyExpress from '@fastify/express';
import express from 'express';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveLayer, protect, type CheckResult } from '../src/index';
import { FORM, send } from './helpers';

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;

let fetchMock: FetchMock;
let verdict: { is_spam: boolean; detection_id: string };
let app: FastifyInstance | undefined;

beforeEach(() => {
  verdict = { is_spam: false, detection_id: 'det_1' };
  fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(verdict), { headers: { 'content-type': 'application/json' } }),
    ),
  );
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** A Fastify app that runs `protect()` through @fastify/express. */
async function build(): Promise<FastifyInstance> {
  const fastify = Fastify();
  await fastify.register(fastifyExpress);

  // Express middleware runs before Fastify parses the body, so the body is
  // parsed by the Express parser, on the same path as the protection.
  fastify.use('/contact', express.urlencoded({ extended: false }));
  fastify.use(
    '/contact',
    protect({
      client: new ActiveLayer({ apiKey: 'test-key', fetch: fetchMock }),
      fields: { email: 'email', message: 'message' },
      type: 'form',
    }),
  );

  // The stream was consumed by the Express parser: hand Fastify the parsed body.
  fastify.addContentTypeParser('application/x-www-form-urlencoded', (request, _payload, done) => {
    done(null, (request.raw as { body?: unknown }).body);
  });

  fastify.post('/contact', async (request) => {
    const raw = request.raw as { activelayer?: CheckResult };
    return { ok: true, body: request.body, activelayer: raw.activelayer ?? null };
  });

  await fastify.listen({ port: 0, host: '127.0.0.1' });
  app = fastify;
  return fastify;
}

describe('protect() on Fastify through @fastify/express', () => {
  const body = 'email=jane%40example.com&message=Hello';

  it('checks the form and lets clean submissions reach the Fastify route', async () => {
    const fastify = await build();
    const res = await send(fastify.server, '/contact', {
      body,
      headers: { ...FORM, 'user-agent': 'UA-fastify' },
    });

    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({
      ok: true,
      body: { email: 'jane@example.com', message: 'Hello' },
      activelayer: { isSpam: false, detectionId: 'det_1' },
    });

    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(sent).toMatchObject({
      email: 'jane@example.com',
      message: 'Hello',
      ip: '127.0.0.1',
      user_agent: 'UA-fastify',
    });
  });

  it('answers spam with 422 before the Fastify route runs', async () => {
    verdict.is_spam = true;
    const fastify = await build();
    const res = await send(fastify.server, '/contact', { body, headers: FORM });

    expect(res.status).toBe(422);
    expect(res.json()).toMatchObject({ error: 'spam_detected' });
  });
});
