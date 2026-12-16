/**
 * A submitted form, in whatever shape the framework hands it over:
 * `FormData`, `URLSearchParams`, or a parsed body object.
 */
export type SubmissionSource = FormData | URLSearchParams | Record<string, unknown>;

import { ActiveLayerError } from './errors';

function isGetter(source: unknown): source is {
  get(name: string): unknown;
  has(name: string): boolean;
  getAll?: (name: string) => unknown[];
} {
  return (
    typeof source === 'object' &&
    source !== null &&
    typeof (source as { get?: unknown }).get === 'function' &&
    typeof (source as { has?: unknown }).has === 'function'
  );
}

/**
 * Read one field. Returns `undefined` when the submission does not contain it.
 *
 * A field that `FormData` or `URLSearchParams` holds more than once is
 * returned as the list of all its values, never as just the first one, so a
 * repeated field cannot go unnoticed.
 */
export function readField(source: SubmissionSource | null | undefined, name: string): unknown {
  if (!source || typeof source !== 'object') {
    return undefined;
  }

  if (isGetter(source)) {
    if (!source.has(name)) {
      return undefined;
    }
    if (typeof source.getAll === 'function') {
      const all = source.getAll(name);
      if (all.length > 1) {
        return all;
      }
    }
    return source.get(name);
  }

  const record = source as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, name)) {
    return record[name];
  }

  // Dot path into a nested body, for example "user.email".
  if (name.includes('.')) {
    let current: unknown = record;
    for (const part of name.split('.')) {
      if (
        typeof current !== 'object' ||
        current === null ||
        !Object.prototype.hasOwnProperty.call(current, part)
      ) {
        return undefined;
      }
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }

  return undefined;
}

/** Read one field as text. Files, objects and missing fields give `undefined`. */
export function readText(
  source: SubmissionSource | null | undefined,
  name: string,
): string | undefined {
  const value = readField(source, name);
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

/** Which submitted fields hold the email, name, message and website. */
export interface FieldMap {
  /** Field holding the sender's email. Default `'email'`. */
  email?: string | false;
  /** Field or fields holding the sender's name; several are joined with a space. Default `'name'`. */
  name?: string | string[] | false;
  /** Field or fields holding the text to check; several are joined with blank lines. Default `'message'`. */
  message?: string | string[] | false;
  /** Field holding a website the sender entered. Not read by default. */
  websiteUrl?: string | false;
}

export interface ExtractedFields {
  email?: string;
  name?: string;
  message?: string;
  websiteUrl?: string;
}

/**
 * Read a field that must hold a single value. A field that was submitted
 * more than once, or as a list or object, is refused: frameworks disagree on
 * which value of a repeated field they keep (the first, the last, a list),
 * so checking one of them would say nothing about the one that gets used.
 */
function readSingle(source: SubmissionSource, name: string): string | undefined {
  const value = readField(source, name);
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  throw invalidField(name, Array.isArray(value));
}

/** The error for a field that does not hold a single value. */
export function invalidField(name: string, repeated: boolean): ActiveLayerError {
  return new ActiveLayerError(
    'invalid_field',
    repeated
      ? `ActiveLayer: the field "${name}" was submitted more than once.`
      : `ActiveLayer: the field "${name}" must be a single value.`,
  );
}

function join(
  source: SubmissionSource,
  names: string | string[] | false | undefined,
  fallback: string | undefined,
  separator: string,
): string | undefined {
  if (names === false) {
    return undefined;
  }
  const list = names === undefined ? (fallback ? [fallback] : []) : ([] as string[]).concat(names);
  const parts: string[] = [];
  for (const name of list) {
    const text = readSingle(source, name);
    if (text !== undefined && text.trim() !== '') {
      parts.push(text.trim());
    }
  }
  return parts.length > 0 ? parts.join(separator) : undefined;
}

/**
 * Pull the checked values out of a submission according to a field map.
 *
 * Throws an `ActiveLayerError` with the code `invalid_field` when a mapped
 * field was submitted more than once, or as a list or object.
 */
export function extractFields(source: SubmissionSource, fields: FieldMap = {}): ExtractedFields {
  const out: ExtractedFields = {};
  const email = join(source, fields.email, 'email', ' ');
  const name = join(source, fields.name, 'name', ' ');
  const message = join(source, fields.message, 'message', '\n\n');
  const websiteUrl = join(source, fields.websiteUrl, undefined, ' ');

  if (email !== undefined) out.email = email;
  if (name !== undefined) out.name = name;
  if (message !== undefined) out.message = message;
  if (websiteUrl !== undefined) out.websiteUrl = websiteUrl;
  return out;
}
