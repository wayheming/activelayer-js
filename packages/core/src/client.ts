import { callSafely } from './callbacks';
import { ActiveLayerError } from './errors';
import {
  buildCheckPayload,
  type CheckContext,
  type CheckInput,
  type SubmissionType,
} from './payload';
import type { ExpectSignals } from './signals';
import { extractFields, type FieldMap, type SubmissionSource } from './source';

declare const __ACTIVELAYER_CORE_VERSION__: string;

/** Version of this package. */
export const VERSION: string = __ACTIVELAYER_CORE_VERSION__;

export const DEFAULT_BASE_URL = 'https://api.activelayer.com/api/v1';
export const DEFAULT_TIMEOUT_MS = 2000;

export interface ActiveLayerOptions {
  /**
   * Your project's API key. Defaults to the `ACTIVELAYER_API_KEY` environment
   * variable. Keep it on the server: never ship it to the browser.
   */
  apiKey?: string;
  /** Base URL of the API. Defaults to the `ACTIVELAYER_API_URL` environment variable, then production. */
  baseUrl?: string;
  /** How long to wait for the API, in milliseconds. Default `2000`. */
  timeoutMs?: number;
  /**
   * What happens when the API cannot be reached, times out or answers with an
   * error. `true` (default): the check resolves as not spam, so an outage
   * never blocks your visitors. `false`: the check throws an `ActiveLayerError`.
   */
  failOpen?: boolean;
  /**
   * Called with every error, including the ones that fail open. Use it for
   * logging. Whatever it throws or rejects with is ignored.
   */
  onError?: (error: ActiveLayerError) => unknown;
  /** `fetch` implementation. Defaults to the global one. */
  fetch?: typeof fetch;
  /** Added to the `User-Agent` of API requests, for example `'my-app/1.2.0'`. */
  userAgent?: string;
  /** Allow constructing the client in a browser. This exposes your API key: do not use it. */
  dangerouslyAllowBrowser?: boolean;
}

export interface RequestOptions {
  /** Override the client's timeout for this call. */
  timeoutMs?: number;
  /** Override the client's `failOpen` for this call. */
  failOpen?: boolean;
}

export interface CheckResult {
  /**
   * `true` when the submission should be rejected: the API judged it spam, or
   * a checked field was submitted more than once (then `error.code` is
   * `'invalid_field'` and the API was not asked).
   */
  isSpam: boolean;
  /** Identifier of this check. Keep it to report feedback later. `null` when the check failed open. */
  detectionId: string | null;
  /** Time the API spent on the check, as reported by the API. */
  executionTime: number | null;
  /** `true` when the API could not be asked and the submission was let through. */
  failedOpen: boolean;
  /** The reason the check failed open, or the reason the submission was refused without a check. */
  error?: ActiveLayerError;
}

export interface FeedbackInput {
  /** The `detectionId` of the check being corrected. */
  detectionId: string;
  /** The right verdict: `true` if it was spam, `false` if it was legitimate. */
  isSpam: boolean;
}

export interface FeedbackResult {
  ok: boolean;
  message?: string;
  error?: ActiveLayerError;
}

export interface VerifyResult {
  /** `true` when the API accepted the key. */
  valid: boolean;
  /** Whatever the API returned about the key. */
  data?: unknown;
  error?: ActiveLayerError;
}

/** Options for checking a submitted form as a whole. */
export interface CheckSubmissionOptions {
  /** Which submitted fields hold the email, name, message and website. */
  fields?: FieldMap;
  /** Kind of submission. Default `'form'`. */
  type?: SubmissionType;
  /** The visitor's IP address. */
  ip?: string | null;
  /** The visitor's `User-Agent` header. */
  userAgent?: string | null;
  /** Your identifier of the form. */
  formId?: string | number;
  /** Human-readable name of the form. */
  formName?: string;
  context?: CheckContext;
  /** Which signal fields the form renders. See {@link ExpectSignals}. */
  expectSignals?: ExpectSignals;
  /**
   * Read the signal fields from here instead of from the submission. Use it
   * when the submission is validated data that no longer holds them.
   */
  signals?: SubmissionSource | null;
  timestamp?: Date | number;
}

function env(name: string): string | undefined {
  try {
    if (typeof process !== 'undefined' && process.env) {
      const value = process.env[name];
      return value ? value : undefined;
    }
  } catch {
    // No process object on this runtime.
  }
  return undefined;
}

function isBrowser(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as { document?: unknown }).document !== 'undefined' &&
    typeof (globalThis as { Deno?: unknown }).Deno === 'undefined'
  );
}

function failedOpen(error: ActiveLayerError): CheckResult {
  return { isSpam: false, detectionId: null, executionTime: null, failedOpen: true, error };
}

/**
 * Combine a submitted form and the per-request options into a check input.
 * Throws an `ActiveLayerError` (`invalid_field`) when a mapped field was
 * submitted more than once.
 */
export function buildSubmissionInput(
  source: SubmissionSource,
  options: CheckSubmissionOptions = {},
): CheckInput {
  const context: CheckContext = { ...options.context };
  if (options.formId !== undefined) context.formId = options.formId;
  if (options.formName !== undefined) context.formName = options.formName;

  const input: CheckInput = {
    ...extractFields(source, options.fields),
    type: options.type ?? 'form',
    context,
    signals: options.signals !== undefined ? options.signals : source,
  };
  if (options.ip !== undefined) input.ip = options.ip;
  if (options.userAgent !== undefined) input.userAgent = options.userAgent;
  if (options.expectSignals !== undefined) input.expectSignals = options.expectSignals;
  if (options.timestamp !== undefined) input.timestamp = options.timestamp;
  return input;
}

/** Client for the ActiveLayer API. Create one and reuse it. */
export class ActiveLayer {
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly failOpen: boolean;
  private readonly onError: ((error: ActiveLayerError) => unknown) | undefined;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly userAgent: string;

  constructor(options: ActiveLayerOptions = {}) {
    if (isBrowser() && !options.dangerouslyAllowBrowser) {
      throw new ActiveLayerError(
        'invalid_request',
        'ActiveLayer: the API client must run on the server. Running it in a browser would expose your API key.',
      );
    }

    this.apiKey = options.apiKey || env('ACTIVELAYER_API_KEY');
    this.baseUrl = (options.baseUrl || env('ACTIVELAYER_API_URL') || DEFAULT_BASE_URL).replace(
      /\/+$/,
      '',
    );
    this.timeoutMs =
      typeof options.timeoutMs === 'number' && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_TIMEOUT_MS;
    this.failOpen = options.failOpen !== false;
    this.onError = options.onError;
    this.fetchImpl = options.fetch;
    this.userAgent =
      `activelayer-js/${VERSION}` + (options.userAgent ? ` ${options.userAgent}` : '');
  }

  /**
   * Check a submission. Comments (`type: 'comment'`) go to the comment
   * endpoint, everything else to the general one.
   */
  async check(input: CheckInput, options: RequestOptions = {}): Promise<CheckResult> {
    const path = input.type === 'comment' ? '/check-comment' : '/check';
    try {
      const body = await this.request('POST', path, buildCheckPayload(input), options);
      return this.parseVerdict(body);
    } catch (error) {
      if (error instanceof ActiveLayerError && error.code === 'invalid_field') {
        // Not an outage, so it never fails open: the same field arrived more
        // than once and there is no telling which value would be processed.
        return this.refuse(error);
      }
      return this.settle(error, options, failedOpen);
    }
  }

  /** Check a comment. Same as `check({ ...input, type: 'comment' })`. */
  checkComment(input: Omit<CheckInput, 'type'>, options?: RequestOptions): Promise<CheckResult> {
    return this.check({ ...input, type: 'comment' }, options);
  }

  /**
   * Check a submitted form as a whole: the mapped fields are read from it,
   * and so are the signal fields.
   *
   * A mapped field that was submitted more than once is rejected (`isSpam:
   * true`, `error.code === 'invalid_field'`) without asking the API.
   */
  async checkSubmission(
    source: SubmissionSource,
    options: CheckSubmissionOptions = {},
    requestOptions?: RequestOptions,
  ): Promise<CheckResult> {
    let input: CheckInput;
    try {
      input = buildSubmissionInput(source, options);
    } catch (error) {
      if (error instanceof ActiveLayerError && error.code === 'invalid_field') {
        return this.refuse(error);
      }
      return this.settle(error, requestOptions ?? {}, failedOpen);
    }
    return this.check(input, requestOptions);
  }

  /** Tell ActiveLayer that a verdict was wrong, or confirm that it was right. */
  async feedback(input: FeedbackInput, options: RequestOptions = {}): Promise<FeedbackResult> {
    try {
      if (!input || typeof input.detectionId !== 'string' || input.detectionId === '') {
        throw new ActiveLayerError('invalid_request', 'ActiveLayer: feedback needs a detectionId.');
      }
      if (typeof input.isSpam !== 'boolean') {
        throw new ActiveLayerError('invalid_request', 'ActiveLayer: feedback needs isSpam.');
      }
      const body = await this.request(
        'POST',
        '/feedback',
        { detection_id: input.detectionId, is_spam: input.isSpam },
        options,
      );
      const message = (body as { message?: unknown } | null)?.message;
      return typeof message === 'string' ? { ok: true, message } : { ok: true };
    } catch (error) {
      return this.settle(error, options, (failure) => ({ ok: false, error: failure }));
    }
  }

  /** Check that the API key is accepted. A rejected key resolves with `valid: false`. */
  async verify(options: RequestOptions = {}): Promise<VerifyResult> {
    try {
      const data = await this.request('GET', '/verify', undefined, options);
      return { valid: true, data };
    } catch (error) {
      if (
        error instanceof ActiveLayerError &&
        (error.code === 'missing_api_key' || error.status === 401 || error.status === 403)
      ) {
        this.report(error);
        return { valid: false, error };
      }
      return this.settle(error, options, (failure) => ({ valid: false, error: failure }));
    }
  }

  private parseVerdict(body: unknown): CheckResult {
    const data = body as { is_spam?: unknown; detection_id?: unknown; execution_time?: unknown };
    if (typeof data !== 'object' || data === null || typeof data.is_spam !== 'boolean') {
      throw new ActiveLayerError('invalid_response', 'ActiveLayer: the API returned no verdict.', {
        body,
      });
    }
    return {
      isSpam: data.is_spam,
      detectionId:
        typeof data.detection_id === 'string' || typeof data.detection_id === 'number'
          ? String(data.detection_id)
          : null,
      executionTime: typeof data.execution_time === 'number' ? data.execution_time : null,
      failedOpen: false,
    };
  }

  /** The result for a submission that is refused without asking the API. */
  private refuse(error: ActiveLayerError): CheckResult {
    this.report(error);
    return { isSpam: true, detectionId: null, executionTime: null, failedOpen: false, error };
  }

  /** Neither a throw nor a rejected promise of the callback changes the outcome. */
  private report(error: ActiveLayerError): void {
    callSafely(this.onError, error);
  }

  /** Turn a failure into the fail-open result, or rethrow it when failing closed. */
  private settle<T>(
    error: unknown,
    options: RequestOptions,
    fallback: (failure: ActiveLayerError) => T,
  ): T {
    const failure =
      error instanceof ActiveLayerError
        ? error
        : new ActiveLayerError(
            'invalid_request',
            error instanceof Error ? error.message : 'ActiveLayer: unexpected error.',
            { cause: error },
          );

    this.report(failure);

    if (!(options.failOpen ?? this.failOpen)) {
      throw failure;
    }
    return fallback(failure);
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    options: RequestOptions,
  ): Promise<unknown> {
    if (!this.apiKey) {
      throw new ActiveLayerError(
        'missing_api_key',
        'ActiveLayer: no API key. Pass `apiKey` or set the ACTIVELAYER_API_KEY environment variable.',
      );
    }

    const fetchImpl = this.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
    if (!fetchImpl) {
      throw new ActiveLayerError(
        'network',
        'ActiveLayer: no fetch implementation is available. Pass one with the `fetch` option.',
      );
    }

    const timeoutMs =
      typeof options.timeoutMs === 'number' && options.timeoutMs > 0
        ? options.timeoutMs
        : this.timeoutMs;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The deadline covers the whole exchange: connecting, the response
    // headers and reading the body. It does not rely on the fetch
    // implementation honouring the abort signal, it only asks it to.
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(
          new ActiveLayerError(
            'timeout',
            `ActiveLayer: no answer from the API within ${timeoutMs} ms.`,
          ),
        );
        controller.abort();
      }, timeoutMs);
    });
    // Nothing is listening once the request has settled.
    deadline.catch(() => {});
    const beforeDeadline = <T>(work: Promise<T>): Promise<T> => {
      // A read that is abandoned at the deadline rejects later, when it is aborted.
      work.catch(() => {});
      return Promise.race([work, deadline]);
    };

    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: 'application/json',
        'User-Agent': this.userAgent,
      };
      const init: RequestInit = { method, headers, signal: controller.signal };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }

      let response: Response;
      try {
        response = await beforeDeadline(Promise.resolve(fetchImpl(this.baseUrl + path, init)));
      } catch (cause) {
        if (cause instanceof ActiveLayerError) {
          throw cause;
        }
        throw new ActiveLayerError('network', 'ActiveLayer: the API could not be reached.', {
          cause,
        });
      }

      let raw: string;
      try {
        raw = await beforeDeadline(response.text());
      } catch (cause) {
        if (cause instanceof ActiveLayerError) {
          throw cause;
        }
        throw new ActiveLayerError(
          'network',
          'ActiveLayer: the connection failed while the answer of the API was read.',
          { status: response.status, cause },
        );
      }

      let parsed: unknown;
      try {
        parsed = raw === '' ? undefined : JSON.parse(raw);
      } catch (cause) {
        if (response.ok) {
          throw new ActiveLayerError(
            'invalid_response',
            'ActiveLayer: the API returned a body that is not JSON.',
            { status: response.status, cause },
          );
        }
        parsed = undefined;
      }

      if (!response.ok) {
        const detail = (parsed as { message?: unknown; error?: unknown } | undefined) ?? {};
        const reason =
          typeof detail.message === 'string'
            ? detail.message
            : typeof detail.error === 'string'
              ? detail.error
              : response.statusText || 'request failed';
        throw new ActiveLayerError(
          'http',
          `ActiveLayer: the API answered ${response.status} (${reason}).`,
          { status: response.status, body: parsed },
        );
      }

      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Create an API client. */
export function createClient(options: ActiveLayerOptions = {}): ActiveLayer {
  return new ActiveLayer(options);
}
