import {
  ActiveLayer,
  ActiveLayerError,
  extractFields,
  resolveClientIp,
  type ActiveLayerOptions,
  type CheckResult,
  type CheckSubmissionOptions,
  type HeadersLike,
  type RequestOptions,
  type SubmissionSource,
  type TrustedProxy,
} from '@activelayer/core';

declare const __ACTIVELAYER_NEXT_VERSION__: string;

/** Version of this package. */
export const VERSION: string = __ACTIVELAYER_NEXT_VERSION__;

export { ActiveLayer, ActiveLayerError, createClient, resolveClientIp } from '@activelayer/core';
export type {
  ActiveLayerErrorCode,
  ActiveLayerOptions,
  CheckContext,
  CheckInput,
  CheckResult,
  ExpectSignals,
  FeedbackInput,
  FeedbackResult,
  FieldMap,
  SubmissionSource,
  SubmissionType,
  TrustedProxy,
  VerifyResult,
} from '@activelayer/core';

/** Settings shared by every helper in this package. */
export interface ActiveLayerNextConfig extends Pick<
  ActiveLayerOptions,
  'apiKey' | 'baseUrl' | 'timeoutMs' | 'failOpen' | 'onError' | 'fetch'
> {
  /**
   * What sits in front of your app, so the visitor's IP address is read from
   * a header that can be believed: `'vercel'`, `'cloudflare'`, a number of
   * reverse proxies, `{ header }`, `'none'`, or `'auto'` (default).
   *
   * `'auto'` uses the address Vercel reports when the app runs on Vercel and
   * trusts no header anywhere else. Vercel is recognised by its `VERCEL`
   * system environment variable: a project that has system environment
   * variables disabled must enable them or set `'vercel'`. A self-hosted app therefore has to set
   * this (or pass `ip`): Next.js does not expose the address of the
   * connection, and without one the API falls back to the address of your
   * server for every visitor.
   */
  trustedProxy?: TrustedProxy;
  /** Use this client instead of creating one from the other settings. */
  client?: ActiveLayer;
}

/** Options for one check. */
export interface CheckOptions
  extends Omit<CheckSubmissionOptions, 'ip' | 'userAgent'>, ActiveLayerNextConfig {
  /** The visitor's IP address, if you already know it. Skips header detection. */
  ip?: string | null;
  /** The visitor's user agent, if you already know it. */
  userAgent?: string | null;
  /** Request headers to read instead of calling `headers()` from `next/headers`. */
  headers?: HeadersLike;
}

const clients = new Map<string, ActiveLayer>();

function env(name: string): string | undefined {
  return typeof process !== 'undefined' && process.env ? process.env[name] : undefined;
}

function clientFor(config: ActiveLayerNextConfig): ActiveLayer {
  if (config.client) {
    return config.client;
  }

  const options: ActiveLayerOptions = { userAgent: `next/${VERSION}` };
  if (config.apiKey !== undefined) options.apiKey = config.apiKey;
  if (config.baseUrl !== undefined) options.baseUrl = config.baseUrl;
  if (config.timeoutMs !== undefined) options.timeoutMs = config.timeoutMs;
  if (config.failOpen !== undefined) options.failOpen = config.failOpen;
  if (config.onError !== undefined) options.onError = config.onError;
  if (config.fetch !== undefined) options.fetch = config.fetch;

  // Functions cannot be part of a cache key, so those clients are not shared.
  if (config.onError || config.fetch) {
    return new ActiveLayer(options);
  }

  // The environment is part of the key, so a changed variable is picked up.
  const key = JSON.stringify([
    config.apiKey ?? env('ACTIVELAYER_API_KEY'),
    config.baseUrl ?? env('ACTIVELAYER_API_URL'),
    config.timeoutMs,
    config.failOpen,
  ]);
  let client = clients.get(key);
  if (!client) {
    client = new ActiveLayer(options);
    clients.set(key, client);
  }
  return client;
}

/** `timeoutMs` and `failOpen` of one call. They also apply when a shared `client` is used. */
function requestOptions(options: ActiveLayerNextConfig): RequestOptions {
  const out: RequestOptions = {};
  if (options.timeoutMs !== undefined) out.timeoutMs = options.timeoutMs;
  if (options.failOpen !== undefined) out.failOpen = options.failOpen;
  return out;
}

let warnedAboutIp = false;

/**
 * Say once that the visitor's address is unknown. The check still runs, but
 * the API then uses the address the check came from, which is this server.
 */
function warnAboutUnknownIp(): void {
  if (warnedAboutIp) {
    return;
  }
  warnedAboutIp = true;
  console.warn(
    "ActiveLayer: the visitor's IP address is unknown, so checks are made with the address of " +
      'this server. Outside Vercel no forwarding header is trusted by default: set `trustedProxy` ' +
      "to what sits in front of the app (for example 1 for one reverse proxy), or pass `ip`. On Vercel with system environment variables disabled, set `trustedProxy: 'vercel'`. Set `trustedProxy: 'none'` to silence this.",
  );
}

function readHeader(headers: HeadersLike, name: string): string | null {
  if (typeof (headers as { get?: unknown }).get === 'function') {
    return (headers as { get(name: string): string | null }).get(name);
  }
  const value = (headers as Record<string, string | string[] | undefined>)[name];
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

async function requestHeaders(options: CheckOptions): Promise<HeadersLike | null> {
  if (options.headers) {
    return options.headers;
  }
  if (options.ip !== undefined && options.userAgent !== undefined) {
    return null;
  }
  // Loaded on demand, so this module also works where `next/headers` does not exist.
  const { headers } = await import('next/headers');
  return await headers();
}

function submissionOptions(
  options: CheckOptions,
  headers: HeadersLike | null,
): CheckSubmissionOptions {
  const out: CheckSubmissionOptions = {};
  if (options.fields !== undefined) out.fields = options.fields;
  if (options.type !== undefined) out.type = options.type;
  if (options.formId !== undefined) out.formId = options.formId;
  if (options.formName !== undefined) out.formName = options.formName;
  if (options.context !== undefined) out.context = options.context;
  if (options.expectSignals !== undefined) out.expectSignals = options.expectSignals;
  if (options.timestamp !== undefined) out.timestamp = options.timestamp;

  if (options.ip !== undefined) {
    out.ip = options.ip;
  } else if (headers) {
    out.ip = resolveClientIp(headers, { trustedProxy: options.trustedProxy });
    if (!out.ip && (options.trustedProxy === undefined || options.trustedProxy === 'auto')) {
      warnAboutUnknownIp();
    }
  }

  if (options.userAgent !== undefined) {
    out.userAgent = options.userAgent;
  } else if (headers) {
    out.userAgent = readHeader(headers, 'user-agent');
  }

  return out;
}

/**
 * Check a form submission inside a Server Action (or anywhere on the server
 * during a request). The visitor's IP address and user agent are read from
 * the request headers.
 *
 * ```ts
 * 'use server';
 * import { checkSubmission } from '@activelayer/next';
 *
 * export async function send(formData: FormData) {
 *   const { isSpam } = await checkSubmission(formData, {
 *     fields: { email: 'email', message: 'message' },
 *     type: 'form',
 *   });
 *   if (isSpam) return { error: 'Your message could not be sent.' };
 *   // ...
 * }
 * ```
 */
export async function checkSubmission(
  source: SubmissionSource,
  options: CheckOptions = {},
): Promise<CheckResult> {
  const headers = await requestHeaders(options);
  return clientFor(options).checkSubmission(
    source,
    submissionOptions(options, headers),
    requestOptions(options),
  );
}

/** A Route Handler: `(request, context) => Response`. */
export type RouteHandler<Context = unknown, Req extends Request = Request> = (
  request: Req,
  context: Context,
) => Response | Promise<Response>;

/** A Route Handler that also receives the result of the check. */
export type ProtectedRouteHandler<Context = unknown, Req extends Request = Request> = (
  request: Req,
  context: Context,
  /** The result of the check, or `null` when the request was not checked (no form or JSON body). */
  activelayer: CheckResult | null,
) => Response | Promise<Response>;

export interface WithActiveLayerOptions extends Omit<CheckOptions, 'headers'> {
  /**
   * Build the response for a submission that is spam. Default: a `422` JSON
   * response `{ error: 'spam_detected', message }`.
   */
  onSpam?: (request: Request, result: CheckResult) => Response | Promise<Response>;
  /**
   * `true` (default): answer spam without calling your handler. `false`: always
   * call the handler and let it decide, using its third argument.
   */
  block?: boolean;
}

const CHECKED_METHODS = ['POST', 'PUT', 'PATCH'];

async function readBody(request: Request): Promise<SubmissionSource | null> {
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  try {
    // The clone leaves the body of the original request unread for the handler.
    if (type.includes('application/json')) {
      const body: unknown = await request.clone().json();
      return typeof body === 'object' && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : null;
    }
    if (
      type.includes('application/x-www-form-urlencoded') ||
      type.includes('multipart/form-data')
    ) {
      return await request.clone().formData();
    }
  } catch {
    // A body that cannot be parsed is left for the handler to reject.
  }
  return null;
}

/**
 * Wrap a Route Handler so that form and JSON submissions are checked before
 * your code runs. Spam gets a `422` response; everything else reaches the
 * handler with an unread request body.
 *
 * ```ts
 * // app/api/contact/route.ts
 * import { withActiveLayer } from '@activelayer/next';
 *
 * export const POST = withActiveLayer(
 *   async (request) => {
 *     const data = await request.formData();
 *     // ...
 *     return Response.json({ ok: true });
 *   },
 *   { fields: { email: 'email', message: 'message' }, type: 'form' },
 * );
 * ```
 */
export function withActiveLayer<Context = unknown, Req extends Request = Request>(
  handler: ProtectedRouteHandler<Context, Req>,
  options: WithActiveLayerOptions = {},
): RouteHandler<Context, Req> {
  return async (request, context) => {
    if (!CHECKED_METHODS.includes(request.method.toUpperCase())) {
      return handler(request, context, null);
    }

    const body = await readBody(request);
    if (!body) {
      return handler(request, context, null);
    }

    const result = await checkSubmission(body, { ...options, headers: request.headers });

    if (result.isSpam && options.block !== false) {
      if (options.onSpam) {
        return options.onSpam(request, result);
      }
      return Response.json({ error: 'spam_detected', message: SPAM_MESSAGE }, { status: 422 });
    }

    return handler(request, context, result);
  };
}

/** The part of Zod's refinement context that `notSpam()` uses. Works with Zod 3 and 4. */
export interface RefinementContextLike {
  addIssue(issue: { code: 'custom'; message: string; path?: (string | number)[] }): void;
  /** Zod 4: the issues found so far. */
  issues?: readonly unknown[];
}

export interface NotSpamOptions extends CheckOptions {
  /** Error message of the issue added for spam. */
  message?: string;
  /** Path of the issue. Default `[]`, a form-level error. */
  path?: (string | number)[];
  /**
   * The raw submission. Pass the `FormData` here, for two reasons. Zod drops
   * fields the schema does not list, including the signal fields, which are
   * read from it. And it is the only place where a repeated field is
   * visible: a checked field that it holds more than once is rejected
   * (`error.code === 'invalid_field'`) without asking the API.
   */
  formData?: SubmissionSource;
  /** Called with the result of the check, for example to store the `detectionId`. */
  onResult?: (result: CheckResult) => void;
}

/** Whether the raw submission holds a checked field more than once, or as a list or object. */
function repeatsCheckedField(raw: SubmissionSource, options: NotSpamOptions): boolean {
  try {
    extractFields(raw, options.fields);
    return false;
  } catch (error) {
    if (error instanceof ActiveLayerError && error.code === 'invalid_field') {
      return true;
    }
    throw error;
  }
}

function isFormSource(value: unknown): value is FormData | URLSearchParams {
  return (
    (typeof FormData !== 'undefined' && value instanceof FormData) ||
    (typeof URLSearchParams !== 'undefined' && value instanceof URLSearchParams)
  );
}

/** Check data that already passed validation. The signals come from the raw submission. */
async function checkParsed(data: unknown, options: NotSpamOptions): Promise<CheckResult> {
  const headers = await requestHeaders(options);
  const client = clientFor(options);
  const fields = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};

  const submission = submissionOptions(options, headers);
  let source: SubmissionSource = fields;
  if (options.formData) {
    // Zod drops the signal fields, so they are read from the raw submission.
    submission.signals = options.formData;
    // The parsed data holds one value per field, whatever was posted:
    // Object.fromEntries() keeps the last of a repeated field. Only the raw
    // submission shows that a checked field arrived more than once, so it is
    // held to the same rule as in withActiveLayer().
    if (repeatsCheckedField(options.formData, options)) {
      // The client refuses it (invalid_field) without asking the API.
      source = options.formData;
    }
  }
  const result = await client.checkSubmission(source, submission, requestOptions(options));

  if (options.onResult) {
    options.onResult(result);
  }
  return result;
}

const SPAM_MESSAGE = 'Your submission could not be accepted.';

/**
 * A Zod refinement that fails when the parsed data is spam. Use it with
 * `.superRefine()` and parse with `safeParseAsync()` or `parseAsync()`.
 *
 * ```ts
 * const schema = z
 *   .object({ email: z.string().email(), message: z.string().min(1) })
 *   .superRefine(notSpam({ type: 'form', formData }));
 *
 * const parsed = await schema.safeParseAsync(Object.fromEntries(formData));
 * ```
 *
 * With Zod 4 the check only runs when the fields themselves are valid, so
 * malformed input never costs an API call. Zod 3 does not tell a refinement
 * about earlier issues, and runs it even when a field failed a check such as
 * `.email()` or `.min()`: with Zod 3 use {@link safeParseNotSpam}, which
 * validates first and checks only data that parsed.
 */
export function notSpam(
  options: NotSpamOptions = {},
): (data: unknown, ctx: RefinementContextLike) => Promise<void> {
  return async (data, ctx) => {
    if (typeof data !== 'object' || data === null) {
      return;
    }
    // Zod 4 runs refinements even when a field failed. Invalid input is
    // rejected anyway, so it is not worth a check. Zod 3 has no `issues`.
    if (Array.isArray(ctx.issues) && ctx.issues.length > 0) {
      return;
    }

    const result = await checkParsed(data, options);

    if (result.isSpam) {
      ctx.addIssue({
        code: 'custom',
        message: options.message ?? SPAM_MESSAGE,
        path: options.path ?? [],
      });
    }
  };
}

/** A schema that can be parsed without throwing: any Zod 3 or Zod 4 schema. */
export interface SafeParseSchemaLike<Output, Failure> {
  safeParseAsync(
    input: unknown,
  ): Promise<{ success: true; data: Output } | { success: false; error: Failure }>;
}

export type SafeParseNotSpamResult<Output, Failure> =
  /** The input is valid and not spam. */
  | { success: true; spam: false; data: Output; result: CheckResult }
  /** The input is invalid. It was not checked. */
  | { success: false; spam: false; error: Failure; result: null }
  /** The input is valid, and spam. */
  | { success: false; spam: true; message: string; result: CheckResult };

export type SafeParseNotSpamOptions = Omit<NotSpamOptions, 'path'>;

/**
 * Validate first, then check: the input is parsed with your schema, and only
 * data that parsed is sent to ActiveLayer. Invalid input never costs a check,
 * with any version of Zod.
 *
 * ```ts
 * const schema = z.object({ email: z.string().email(), message: z.string().min(1) });
 *
 * const parsed = await safeParseNotSpam(schema, Object.fromEntries(formData), {
 *   type: 'form',
 *   formData,
 * });
 * if (!parsed.success) {
 *   return parsed.spam ? { error: parsed.message } : { errors: parsed.error.flatten() };
 * }
 * // parsed.data is valid and not spam.
 * ```
 */
export async function safeParseNotSpam<Output, Failure>(
  schema: SafeParseSchemaLike<Output, Failure>,
  input: unknown,
  options: SafeParseNotSpamOptions = {},
): Promise<SafeParseNotSpamResult<Output, Failure>> {
  const parsed = await schema.safeParseAsync(input);
  if (!parsed.success) {
    return { success: false, spam: false, error: parsed.error, result: null };
  }

  // A schema that parses the form data itself (zod-form-data, say) is given
  // the raw submission as its input.
  const raw = options.formData ?? (isFormSource(input) ? input : undefined);
  const result = await checkParsed(parsed.data, raw ? { ...options, formData: raw } : options);
  if (result.isSpam) {
    return { success: false, spam: true, message: options.message ?? SPAM_MESSAGE, result };
  }
  return { success: true, spam: false, data: parsed.data, result };
}

/**
 * Bind your settings once and get the helpers back, so you do not repeat them
 * in every action.
 *
 * ```ts
 * // lib/activelayer.ts
 * import { createActiveLayer } from '@activelayer/next';
 *
 * export const activelayer = createActiveLayer({
 *   trustedProxy: 'vercel',
 *   onError: (error) => console.warn(error.message),
 * });
 * ```
 */
export function createActiveLayer(config: ActiveLayerNextConfig = {}): {
  client: ActiveLayer;
  checkSubmission: typeof checkSubmission;
  withActiveLayer: typeof withActiveLayer;
  notSpam: typeof notSpam;
  safeParseNotSpam: typeof safeParseNotSpam;
} {
  const client = clientFor(config);
  const shared: ActiveLayerNextConfig = { client };
  if (config.trustedProxy !== undefined) shared.trustedProxy = config.trustedProxy;

  return {
    client,
    checkSubmission: (source, options = {}) => checkSubmission(source, { ...shared, ...options }),
    withActiveLayer: (handler, options = {}) => withActiveLayer(handler, { ...shared, ...options }),
    notSpam: (options = {}) => notSpam({ ...shared, ...options }),
    safeParseNotSpam: (schema, input, options = {}) =>
      safeParseNotSpam(schema, input, { ...shared, ...options }),
  };
}
