import {
  ActiveLayer,
  ActiveLayerError,
  callSafely,
  resolveClientIp,
  type ActiveLayerOptions,
  type CheckResult,
  type CheckSubmissionOptions,
  type SubmissionSource,
  type TrustedProxy,
} from '@activelayer/core';

declare const __ACTIVELAYER_EXPRESS_VERSION__: string;

/** Version of this package. */
export const VERSION: string = __ACTIVELAYER_EXPRESS_VERSION__;

export { ActiveLayer, ActiveLayerError, createClient, resolveClientIp } from '@activelayer/core';
export type {
  ActiveLayerErrorCode,
  ActiveLayerOptions,
  CheckContext,
  CheckResult,
  ExpectSignals,
  FieldMap,
  SubmissionType,
  TrustedProxy,
} from '@activelayer/core';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Result of the ActiveLayer check, set by `protect()`. */
      activelayer?: CheckResult;
    }
  }
}

/** The parts of a request that the middleware reads. Express, Connect and Fastify's compatibility layer all match. */
export interface RequestLike {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  /** Express: the client address according to the app's `trust proxy` setting. */
  ip?: string;
  socket?: { remoteAddress?: string };
  activelayer?: CheckResult;
}

/** The parts of a response that the middleware uses. */
export interface ResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(chunk?: string): unknown;
}

export type NextFunction = (error?: unknown) => void;

export interface ProtectOptions<
  Req extends RequestLike = RequestLike,
  Res extends ResponseLike = ResponseLike,
>
  extends
    Omit<CheckSubmissionOptions, 'ip' | 'userAgent'>,
    Pick<
      ActiveLayerOptions,
      'apiKey' | 'baseUrl' | 'timeoutMs' | 'failOpen' | 'onError' | 'fetch'
    > {
  /** Use this client instead of creating one from the other settings. */
  client?: ActiveLayer;
  /**
   * What sits in front of your app, so the visitor's IP address is read from
   * a header that can be believed: `'vercel'`, `'cloudflare'`, a number of
   * reverse proxies, `{ header }`, `'none'` or `'auto'`.
   *
   * When it is not set, the middleware uses `req.ip`, which follows Express'
   * own `trust proxy` setting: the address of the connection unless you told
   * Express to trust a proxy. No forwarding header is believed unless one of
   * the two settings says so. Behind a reverse proxy, configure one of them,
   * or every visitor is checked with the address of the proxy.
   */
  trustedProxy?: TrustedProxy;
  /**
   * `true` (default): answer spam with a `422` and stop. `false`: never
   * answer; set `req.activelayer` and let your route decide.
   */
  block?: boolean;
  /** Answer a spam submission yourself instead of the default `422` JSON response. */
  onSpam?: (req: Req, res: Res, next: NextFunction, result: CheckResult) => void;
  /** Read the submission from somewhere other than `req.body`. */
  getBody?: (req: Req) => unknown;
}

const CHECKED_METHODS = ['POST', 'PUT', 'PATCH'];

let warnedAboutBody = false;

function header(req: RequestLike, name: string): string | null {
  const value = req.headers ? req.headers[name] : undefined;
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/**
 * Middleware that checks the submitted form before your route runs.
 *
 * ```ts
 * app.post(
 *   '/contact',
 *   express.urlencoded({ extended: false }),
 *   protect({ fields: { email: 'email', message: 'message' }, type: 'form' }),
 *   (req, res) => {
 *     // Not spam: handle the submission.
 *   },
 * );
 * ```
 *
 * It needs a parsed body, so put it after `express.urlencoded()` or
 * `express.json()`. The result is available as `req.activelayer`.
 */
export function protect<
  Req extends RequestLike = RequestLike,
  Res extends ResponseLike = ResponseLike,
>(
  options: ProtectOptions<Req, Res> = {},
): (req: Req, res: Res, next: NextFunction) => Promise<void> {
  const clientOptions: ActiveLayerOptions = { userAgent: `express/${VERSION}` };
  if (options.apiKey !== undefined) clientOptions.apiKey = options.apiKey;
  if (options.baseUrl !== undefined) clientOptions.baseUrl = options.baseUrl;
  if (options.timeoutMs !== undefined) clientOptions.timeoutMs = options.timeoutMs;
  if (options.failOpen !== undefined) clientOptions.failOpen = options.failOpen;
  if (options.onError !== undefined) clientOptions.onError = options.onError;
  if (options.fetch !== undefined) clientOptions.fetch = options.fetch;

  // Created on first use, so the API key may be loaded after the app is set up.
  let client: ActiveLayer | undefined = options.client;

  const submission: CheckSubmissionOptions = {};
  if (options.fields !== undefined) submission.fields = options.fields;
  if (options.type !== undefined) submission.type = options.type;
  if (options.formId !== undefined) submission.formId = options.formId;
  if (options.formName !== undefined) submission.formName = options.formName;
  if (options.context !== undefined) submission.context = options.context;
  if (options.expectSignals !== undefined) submission.expectSignals = options.expectSignals;

  return async (req, res, next) => {
    try {
      if (!CHECKED_METHODS.includes((req.method ?? '').toUpperCase())) {
        next();
        return;
      }

      const body = options.getBody ? options.getBody(req) : req.body;
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        // Without a parsed body there is nothing to check. Say so once, loudly:
        // otherwise a missing body parser would silently switch protection off.
        const error = new ActiveLayerError(
          'invalid_request',
          'ActiveLayer: req.body is empty. Add express.urlencoded() or express.json() before protect().',
        );
        if (options.onError) {
          // A logger that throws or rejects must not turn this into an error response.
          callSafely(options.onError, error);
        } else if (!warnedAboutBody) {
          warnedAboutBody = true;
          console.warn(error.message);
        }
        req.activelayer = {
          isSpam: false,
          detectionId: null,
          executionTime: null,
          failedOpen: true,
          error,
        };
        next();
        return;
      }

      const remoteAddress = req.socket ? req.socket.remoteAddress : undefined;
      const ip =
        options.trustedProxy !== undefined
          ? resolveClientIp(req.headers, { trustedProxy: options.trustedProxy, remoteAddress })
          : (req.ip ?? remoteAddress ?? null);

      client ??= new ActiveLayer(clientOptions);

      const result = await client.checkSubmission(body as SubmissionSource, {
        ...submission,
        ip,
        userAgent: header(req, 'user-agent'),
      });
      req.activelayer = result;

      if (result.isSpam && options.block !== false) {
        if (options.onSpam) {
          options.onSpam(req, res, next, result);
          return;
        }
        res.statusCode = 422;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: 'spam_detected',
            message: 'Your submission could not be accepted.',
          }),
        );
        return;
      }

      next();
    } catch (error) {
      // Only reached when failing closed (failOpen: false), or when `getBody` or `onSpam` throws.
      next(error);
    }
  };
}
