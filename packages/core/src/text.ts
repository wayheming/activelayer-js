/**
 * Text helpers shared by everything that shortens a value before it is sent.
 *
 * JavaScript strings are UTF-16: a character outside the Basic Multilingual
 * Plane (most emoji) takes two code units, a surrogate pair. Cutting between
 * the two leaves a lone surrogate, which JSON parsers on the receiving side
 * reject. Every length limit therefore goes through `truncate()`.
 */

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Replace surrogates that are not part of a pair with U+FFFD, so the text is valid Unicode. */
export function toWellFormed(value: string): string {
  const native = (value as { toWellFormed?: () => string }).toWellFormed;
  return typeof native === 'function' ? native.call(value) : value.replace(LONE_SURROGATE, '�');
}

/**
 * Shorten text to at most `max` UTF-16 code units without splitting a
 * surrogate pair: a character that does not fit is dropped as a whole. The
 * result is always valid Unicode.
 */
export function truncate(value: string, max: number): string {
  let text = value;
  if (text.length > max) {
    let end = Math.max(0, Math.floor(max));
    const last = text.charCodeAt(end - 1);
    const next = text.charCodeAt(end);
    // The cut falls between the two halves of a pair: drop the first half too.
    if (end > 0 && last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      end -= 1;
    }
    text = text.slice(0, end);
  }
  return toWellFormed(text);
}
