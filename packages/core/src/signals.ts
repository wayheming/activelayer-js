/**
 * Server-side handling of the signal fields posted by `@activelayer/signals`.
 *
 * The browser is not trusted: every value is validated and re-shaped here
 * before it is sent to the API, and anything malformed is dropped.
 */
import { FIELD_NAMES, type SignalKind } from '@activelayer/signals/fields';
import { invalidField, readField, type SubmissionSource } from './source';
import { truncate } from './text';

export { FIELD_NAMES };
export type { SignalKind };

/** Largest raw signal field that is parsed at all. Real ones are a few kilobytes. */
export const MAX_SIGNAL_FIELD_LENGTH = 64 * 1024;
/** Longest timing string sent to the API. */
export const MAX_TIMING_STRING_LENGTH = 10000;
/** Longest key index string sent to the API. */
export const MAX_INDEX_STRING_LENGTH = 2000;

const MAX_SIGNAL_AGE_MS = 60 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 5000;
const MAX_HONEYPOT_VALUE_LENGTH = 255;
const MAX_HASH_LENGTH = 64;

/**
 * Which signals the form is expected to post.
 *
 * - `undefined` (default): use the signal fields that are present. A field
 *   that is missing is taken to be switched off.
 * - `true`: the form renders all three fields, so a missing one is reported.
 * - a list: the form renders exactly these fields.
 * - `false`: ignore the signal fields.
 */
export type ExpectSignals = boolean | readonly SignalKind[];

export interface ParseSignalsOptions {
  expect?: ExpectSignals;
  /** Current time in milliseconds. Defaults to `Date.now()`. */
  now?: number;
}

/** The part of the request `context` that carries the signals. */
export interface SignalsContext {
  honeypot_signals?: Record<string, unknown>;
  behavioral_signals?: Record<string, unknown>;
  environment_signals?: Record<string, unknown>;
  /** Per-signal report: was the field posted, and was it filled in. */
  signal_integrity?: Partial<Record<SignalKind, string>>;
  /** Set when an expected signal field was missing or empty. */
  signals_stripped?: boolean;
}

type Raw = Record<string, unknown>;

function isNumeric(value: unknown): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  return typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value));
}

function toInt(raw: Raw, key: string, fallback = 0): number {
  const value = raw[key];
  return isNumeric(value) ? Math.trunc(Number(value)) : fallback;
}

function toNullableInt(raw: Raw, key: string): number | null {
  const value = raw[key];
  return isNumeric(value) ? Math.trunc(Number(value)) : null;
}

function toNullableFloat(raw: Raw, key: string): number | null {
  const value = raw[key];
  return isNumeric(value) ? Number(value) : null;
}

function toBool(raw: Raw, key: string): boolean {
  return !!raw[key];
}

/** Plain single-line text: no tags, no control characters, collapsed whitespace. */
function cleanText(value: string, maxLength: number): string {
  return truncate(
    value
      .replace(/<[^>]*>/g, '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    maxLength,
  );
}

function toNullableString(raw: Raw, key: string, maxLength: number): string | null {
  const value = raw[key];
  if (typeof value !== 'string') {
    return null;
  }
  const cleaned = cleanText(value, maxLength);
  return cleaned !== '' ? cleaned : null;
}

/** Cut a `;`-separated string at the last complete segment within `maxLength`. */
function capSegments(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  const cut = value.slice(0, maxLength);
  const lastSeparator = cut.lastIndexOf(';');
  return lastSeparator !== -1 ? cut.slice(0, lastSeparator) : cut;
}

/**
 * Timing samples as the API expects them: `"duration,interval;duration,interval"`.
 * Accepts the arrays the collector posts, or an already formatted string.
 */
export function toTimingString(value: unknown): string {
  let text = '';

  if (Array.isArray(value)) {
    const segments: string[] = [];
    for (const segment of value) {
      if (Array.isArray(segment)) {
        const numbers = segment.filter(isNumeric).map((n) => String(n));
        if (numbers.length > 0) {
          segments.push(numbers.join(','));
        }
      } else if (isNumeric(segment)) {
        segments.push(String(segment));
      }
    }
    text = segments.join(';');
  } else if (typeof value === 'string') {
    text = value;
  }

  text = text.replace(/[^0-9,;.-]/g, '').replace(/^[,;]+|[,;]+$/g, '');
  return capSegments(text, MAX_TIMING_STRING_LENGTH);
}

/** Key indexes as the API expects them: `"0;4;9"`. */
export function toIndexString(value: unknown): string {
  let text = '';

  if (Array.isArray(value)) {
    text = value
      .filter(isNumeric)
      .map((n) => String(Math.trunc(Number(n))))
      .join(';');
  } else if (typeof value === 'string') {
    text = value;
  }

  text = text.replace(/[^0-9;]/g, '').replace(/^;+|;+$/g, '');
  return capSegments(text, MAX_INDEX_STRING_LENGTH);
}

const SCREEN_FIELDS = [
  'width',
  'height',
  'availWidth',
  'availHeight',
  'colorDepth',
  'pixelDepth',
  'devicePixelRatio',
  'pixelRatio',
];

function toScreenInfo(value: unknown): Record<string, number> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as Raw;
  const out: Record<string, number> = {};
  for (const field of SCREEN_FIELDS) {
    if (isNumeric(raw[field])) {
      out[field] = Number(raw[field]);
    }
  }
  return out.width !== undefined && out.height !== undefined ? out : null;
}

const CONNECTION_TYPES = ['4g', '3g', '2g', 'slow-2g'];

function toConnectionType(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const type = value.trim().toLowerCase();
  return CONNECTION_TYPES.includes(type) ? type : null;
}

/** Parse a posted signal field: a JSON string, or an object when the body was JSON. */
function decode(value: unknown): Raw | null {
  let decoded: unknown = value;

  if (typeof value === 'string') {
    if (value === '' || value.length > MAX_SIGNAL_FIELD_LENGTH) {
      return null;
    }
    try {
      decoded = JSON.parse(value);
    } catch {
      return null;
    }
  }

  if (typeof decoded !== 'object' || decoded === null || Array.isArray(decoded)) {
    return null;
  }
  return decoded as Raw;
}

/**
 * Validate the behavioral signals and shape them for the API. Returns `null`
 * when they are missing, malformed, stale or dated in the future.
 */
export function normalizeBehavioralSignals(
  value: unknown,
  now: number = Date.now(),
): Record<string, unknown> | null {
  const raw = decode(value);
  if (!raw || Object.keys(raw).length === 0) {
    return null;
  }

  const inputBegin = toInt(raw, 'input_begin');
  const formSubmit = toInt(raw, 'form_submit');

  if (formSubmit <= 0) {
    return null;
  }
  if (formSubmit > now + FUTURE_TOLERANCE_MS || formSubmit < now - MAX_SIGNAL_AGE_MS) {
    return null;
  }
  if (inputBegin > 0 && inputBegin > formSubmit) {
    return null;
  }

  return {
    input_begin: inputBegin,
    form_submit: formSubmit,

    keypress_count: toInt(raw, 'keypress_count'),
    keypress_timings: toTimingString(raw.keypress_timings),
    modifier_keys: toIndexString(raw.modifier_keys),
    correction_keys: toIndexString(raw.correction_keys),
    keystroke_variance: toNullableFloat(raw, 'keystroke_variance'),

    click_count: toInt(raw, 'click_count'),
    click_timings: toTimingString(raw.click_timings),
    move_count: toInt(raw, 'move_count'),
    move_timings: toTimingString(raw.move_timings),
    mouse_efficiency: toNullableFloat(raw, 'mouse_efficiency'),

    touch_count: toInt(raw, 'touch_count'),
    touch_timings: toTimingString(raw.touch_timings),
    touchmove_count: toInt(raw, 'touchmove_count'),
    has_touch: toBool(raw, 'has_touch'),

    scroll_count: toInt(raw, 'scroll_count'),
    focus_count: toInt(raw, 'focus_count'),
    page_click_count: toInt(raw, 'page_click_count'),
    text_selection_count: toInt(raw, 'text_selection_count'),

    screen_info: toScreenInfo(raw.screen_info),
    timezone: toNullableInt(raw, 'timezone'),
    hardware_concurrency: toNullableInt(raw, 'hardware_concurrency'),
    device_memory: toNullableFloat(raw, 'device_memory'),
    connection_type: toConnectionType(raw.connection_type),
    connection_downlink: toNullableFloat(raw, 'connection_downlink'),
    connection_rtt: toNullableInt(raw, 'connection_rtt'),
  };
}

const AUTOMATION_FRAMEWORKS = [
  'selenium',
  'puppeteer',
  'playwright',
  'phantom',
  'cypress',
  'nightmare',
  'chromedriver',
];

const ENVIRONMENT_FLAGS = [
  'no_plugins',
  'no_languages',
  'chrome_runtime_missing',
  'permissions_inconsistent',
  'cdp_stack_trace_leak',
  'cdp_console_debug_leak',
  'no_outer_dimensions',
  'inner_equals_outer',
  'client_hints_headless',
  'media_devices_available',
  'webrtc_available',
  'screen_suspicious',
  'no_battery_api',
  'no_connection_api',
  'worker_ua_available',
  'worker_ua_mismatch',
  'worker_platform_mismatch',
];

/**
 * Validate the environment signals and shape them for the API. Returns `null`
 * when they are missing, malformed, stale or dated in the future.
 */
export function normalizeEnvironmentSignals(
  value: unknown,
  now: number = Date.now(),
): Record<string, unknown> | null {
  const raw = decode(value);
  if (!raw || !Object.prototype.hasOwnProperty.call(raw, 'check_timestamp')) {
    return null;
  }

  const checkedAt = toInt(raw, 'check_timestamp');
  if (
    checkedAt <= 0 ||
    checkedAt > now + FUTURE_TOLERANCE_MS ||
    checkedAt <= now - MAX_SIGNAL_AGE_MS
  ) {
    return null;
  }

  const framework = typeof raw.automation_framework === 'string' ? raw.automation_framework : '';

  const out: Record<string, unknown> = {
    webdriver: toBool(raw, 'webdriver'),
    automation_framework: AUTOMATION_FRAMEWORKS.includes(framework) ? framework : null,
    headless_ua: toBool(raw, 'headless_ua'),
  };

  for (const flag of ENVIRONMENT_FLAGS) {
    out[flag] = toBool(raw, flag);
  }

  out.webgl_anomaly = toBool(raw, 'webgl_anomaly');
  out.webgl_rendering_hash = toNullableString(raw, 'webgl_rendering_hash', MAX_HASH_LENGTH);
  out.webgl_rendering_noise = toNullableFloat(raw, 'webgl_rendering_noise');
  out.webgl_rendering_suspicious = toBool(raw, 'webgl_rendering_suspicious');

  out.canvas_hash = toNullableString(raw, 'canvas_hash', MAX_HASH_LENGTH);
  out.canvas_suspicious = toBool(raw, 'canvas_suspicious');

  out.audio_sample_rate = toNullableInt(raw, 'audio_sample_rate');
  out.audio_suspicious = toBool(raw, 'audio_suspicious');

  out.fonts_detected_count = toInt(raw, 'fonts_detected_count');
  out.fonts_suspicious = toBool(raw, 'fonts_suspicious');

  out.emoji_rendered = toBool(raw, 'emoji_rendered');
  out.emoji_os_mismatch = toBool(raw, 'emoji_os_mismatch');
  out.emoji_hash = toNullableString(raw, 'emoji_hash', MAX_HASH_LENGTH);

  return out;
}

/** Shape the posted honeypot field for the API. */
export function normalizeHoneypotSignals(value: unknown): Record<string, unknown> {
  let filled = false;
  let text = '';

  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    text = cleanText(String(value), MAX_HONEYPOT_VALUE_LENGTH);
    filled = text !== '';
  } else if (value !== undefined && value !== null) {
    // A file or a nested structure where a text field was rendered.
    filled = true;
  }

  return {
    honeypot_filled: filled,
    honeypot_value: text,
    honeypot_prefilled: false,
    honeypot_focused: false,
    honeypot_focus_time: null,
    honeypot_input_time: null,
  };
}

function isBlank(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim() === '';
  }
  // A parsed JSON body may carry the signals as an object instead of a string.
  return typeof value !== 'object' || value === null || Object.keys(value).length === 0;
}

/**
 * Read the signal fields from a submission and build the `context` entries
 * the API expects, including the integrity report.
 */
export function parseSignals(
  source: SubmissionSource | null | undefined,
  options: ParseSignalsOptions = {},
): SignalsContext {
  const expect = options.expect;
  if (expect === false || !source) {
    return {};
  }

  const now = options.now ?? Date.now();
  const read = (kind: SignalKind): unknown => {
    const value = readField(source, FIELD_NAMES[kind]);
    // A signal field posted twice is refused like any other repeated field.
    if (Array.isArray(value)) {
      throw invalidField(FIELD_NAMES[kind], true);
    }
    return value;
  };
  const values: Record<SignalKind, unknown> = {
    honeypot: read('honeypot'),
    behavioral: read('behavioral'),
    environment: read('environment'),
  };

  const expected = (kind: SignalKind): boolean => {
    if (expect === true) {
      return true;
    }
    if (Array.isArray(expect)) {
      return expect.includes(kind);
    }
    // Not told what to expect: a field that was posted is one the form renders.
    return values[kind] !== undefined;
  };

  const context: SignalsContext = {};
  const integrity: Partial<Record<SignalKind, string>> = {};
  let stripped = false;

  if (expected('environment')) {
    const value = values.environment;
    integrity.environment = value === undefined ? 'absent' : isBlank(value) ? 'empty' : 'ok';
    stripped = stripped || integrity.environment !== 'ok';
    const signals = normalizeEnvironmentSignals(value, now);
    if (signals) {
      context.environment_signals = signals;
    }
  }

  if (expected('behavioral')) {
    const value = values.behavioral;
    integrity.behavioral = value === undefined ? 'absent' : isBlank(value) ? 'empty' : 'ok';
    stripped = stripped || integrity.behavioral !== 'ok';
    const signals = normalizeBehavioralSignals(value, now);
    if (signals) {
      context.behavioral_signals = signals;
    }
  }

  if (expected('honeypot')) {
    const value = values.honeypot;
    integrity.honeypot = value === undefined ? 'absent' : 'present';
    stripped = stripped || value === undefined || typeof value !== 'string';
    if (value !== undefined) {
      context.honeypot_signals = normalizeHoneypotSignals(value);
    }
  }

  if (Object.keys(integrity).length > 0) {
    context.signal_integrity = integrity;
    if (stripped) {
      context.signals_stripped = true;
    }
  }

  return context;
}
