import { normalizeIp } from './ip';
import { parseSignals, type ExpectSignals } from './signals';
import type { SubmissionSource } from './source';
import { truncate } from './text';

/** The kind of submission being checked. */
export type SubmissionType = 'form' | 'comment' | 'user_registration' | 'review';

export const SUBMISSION_TYPES: readonly SubmissionType[] = [
  'form',
  'comment',
  'user_registration',
  'review',
];

/** Request limits of the API. Longer values are shortened so a check is never rejected for size. */
export const LIMITS = {
  message: 20000,
  email: 255,
  name: 255,
  userAgent: 255,
  websiteUrl: 500,
  /** Most keys the `context` object may hold. */
  contextKeys: 50,
  /** Longest value of a `context` key that has no limit of its own. */
  contextValue: 500,
} as const;

/** `context` keys with a documented meaning, and their length limits. */
const CONTEXT_KEYS: Record<string, { key: string; max: number }> = {
  formId: { key: 'form_id', max: 255 },
  formName: { key: 'form_name', max: 1000 },
  siteUrl: { key: 'site_url', max: 2000 },
  postId: { key: 'post_id', max: 255 },
  postTitle: { key: 'post_title', max: 1000 },
  postUrl: { key: 'post_url', max: 2000 },
  postType: { key: 'post_type', max: 255 },
  commentType: { key: 'comment_type', max: 255 },
};

const SNAKE_CONTEXT_LIMITS: Record<string, number> = Object.fromEntries(
  Object.values(CONTEXT_KEYS).map(({ key, max }) => [key, max]),
);

/** Keys the SDK writes itself. They cannot be set through `context`. */
const RESERVED_CONTEXT_KEYS = [
  'honeypot_signals',
  'behavioral_signals',
  'environment_signals',
  'signal_integrity',
  'signals_stripped',
];

type Scalar = string | number | boolean | null | undefined;

/** Extra information about where the submission came from. */
export interface CheckContext {
  /** Your identifier of the form, for example `'contact'`. Shown in the dashboard. */
  formId?: string | number;
  /** Human-readable name of the form. */
  formName?: string;
  /** URL of the site the form is on. */
  siteUrl?: string;
  /** For comments: identifier of the post or page commented on. */
  postId?: string | number;
  postTitle?: string;
  postUrl?: string;
  postType?: string;
  commentType?: string;
  /** Any other scalar is passed through under the key you give it. */
  [key: string]: Scalar;
}

export interface CheckInput {
  /** Kind of submission. Default `'form'`. */
  type?: SubmissionType;
  /** The text to check. */
  message?: string | null;
  email?: string | null;
  name?: string | null;
  /** The visitor's IP address. Leave it out rather than sending your server's address. */
  ip?: string | null;
  /** The visitor's `User-Agent` header. */
  userAgent?: string | null;
  /** A website the visitor entered into the form. */
  websiteUrl?: string | null;
  /** When the submission was made: a `Date`, or Unix time in seconds or milliseconds. Default now. */
  timestamp?: Date | number;
  context?: CheckContext;
  /**
   * The submitted form (`FormData`, `URLSearchParams` or a body object). The
   * signal fields posted by `@activelayer/signals` are read from it.
   */
  signals?: SubmissionSource | null;
  /** Which signal fields the form renders. See {@link ExpectSignals}. */
  expectSignals?: ExpectSignals;
}

/** The JSON body of a check request. */
export interface CheckPayload {
  data_type: SubmissionType;
  message?: string;
  email?: string;
  name?: string;
  ip?: string;
  user_agent?: string;
  website_url?: string;
  timestamp: number;
  context?: Record<string, unknown>;
}

function text(value: unknown, max: number): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  const str = typeof value === 'string' ? value : String(value);
  if (str === '') {
    return undefined;
  }
  // Unicode-safe: a character that straddles the limit is dropped as a whole.
  return truncate(str, max);
}

/** A URL the API accepts, or `undefined`. A missing scheme is assumed to be https. */
export function normalizeWebsiteUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  let candidate = value.trim();
  if (candidate === '') {
    return undefined;
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = 'https://' + candidate;
  }
  if (candidate.length > LIMITS.websiteUrl || /\s/.test(candidate)) {
    return undefined;
  }
  try {
    const url = new URL(candidate);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname.includes('.')) {
      return undefined;
    }
    return candidate;
  } catch {
    return undefined;
  }
}

/** Unix time in whole seconds. */
export function toUnixSeconds(value: Date | number | undefined, now: number = Date.now()): number {
  let ms = now;
  if (value instanceof Date) {
    ms = value.getTime();
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    // Anything this large is already in milliseconds.
    ms = value > 1e11 ? value : value * 1000;
  }
  if (!Number.isFinite(ms) || ms < 0) {
    ms = now;
  }
  return Math.floor(ms / 1000);
}

function buildContext(input: CheckInput, now: number): Record<string, unknown> {
  const context: Record<string, unknown> = {};

  // Signals first: they must survive the key limit.
  Object.assign(context, parseSignals(input.signals, { expect: input.expectSignals, now }));

  for (const [name, value] of Object.entries(input.context ?? {})) {
    if (Object.keys(context).length >= LIMITS.contextKeys) {
      break;
    }
    if (value === null || value === undefined) {
      continue;
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      continue;
    }

    const known = CONTEXT_KEYS[name];
    const key = known ? known.key : name;
    if (RESERVED_CONTEXT_KEYS.includes(key) || key.length > 64) {
      continue;
    }

    const max = known ? known.max : (SNAKE_CONTEXT_LIMITS[key] ?? LIMITS.contextValue);
    const str = text(value, max);
    if (str !== undefined) {
      context[key] = str;
    }
  }

  return context;
}

/** Build the request body for a check, applying every limit of the API. */
export function buildCheckPayload(input: CheckInput, now: number = Date.now()): CheckPayload {
  const type = input.type ?? 'form';
  if (!SUBMISSION_TYPES.includes(type)) {
    throw new TypeError(
      `ActiveLayer: unknown submission type "${String(type)}". Use one of: ${SUBMISSION_TYPES.join(', ')}.`,
    );
  }

  const payload: CheckPayload = {
    data_type: type,
    timestamp: toUnixSeconds(input.timestamp, now),
  };

  const message = text(input.message, LIMITS.message);
  const email = text(input.email, LIMITS.email);
  const name = text(input.name, LIMITS.name);
  const userAgent = text(input.userAgent, LIMITS.userAgent);
  const ip = normalizeIp(input.ip);
  const websiteUrl = normalizeWebsiteUrl(input.websiteUrl);

  if (message !== undefined) payload.message = message;
  if (email !== undefined) payload.email = email;
  if (name !== undefined) payload.name = name;
  if (ip) payload.ip = ip;
  if (userAgent !== undefined) payload.user_agent = userAgent;
  if (websiteUrl !== undefined) payload.website_url = websiteUrl;

  const context = buildContext(input, now);
  if (Object.keys(context).length > 0) {
    payload.context = context;
  }

  return payload;
}
