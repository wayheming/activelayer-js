import { describe, expect, it } from 'vitest';
import type { ActiveLayerError } from '../src/errors';
import { LIMITS, buildCheckPayload, normalizeWebsiteUrl, toUnixSeconds } from '../src/payload';
import { extractFields, readField } from '../src/source';
import { toWellFormed, truncate } from '../src/text';

const NOW = Date.parse('2026-06-01T12:00:00Z');

describe('buildCheckPayload', () => {
  it('defaults to a form checked now', () => {
    expect(buildCheckPayload({}, NOW)).toEqual({ data_type: 'form', timestamp: NOW / 1000 });
  });

  it('leaves out empty values instead of sending blanks', () => {
    const payload = buildCheckPayload(
      { message: '', email: null, name: undefined, ip: '', userAgent: null },
      NOW,
    );
    expect(Object.keys(payload).sort()).toEqual(['data_type', 'timestamp']);
  });

  it('rejects an unknown type', () => {
    expect(() => buildCheckPayload({ type: 'order' as never })).toThrow(/unknown submission type/);
  });

  describe('size limits', () => {
    it('shortens the values the API caps', () => {
      const payload = buildCheckPayload(
        {
          message: 'm'.repeat(50000),
          email: 'e'.repeat(1000),
          name: 'n'.repeat(1000),
          userAgent: 'u'.repeat(1000),
        },
        NOW,
      );
      expect(payload.message).toHaveLength(LIMITS.message);
      expect(payload.email).toHaveLength(LIMITS.email);
      expect(payload.name).toHaveLength(LIMITS.name);
      expect(payload.user_agent).toHaveLength(LIMITS.userAgent);
      expect(LIMITS).toMatchObject({
        message: 20000,
        email: 255,
        name: 255,
        userAgent: 255,
        websiteUrl: 500,
      });
    });

    it('shortens context values to their limits', () => {
      const long = 'x'.repeat(5000);
      const payload = buildCheckPayload(
        {
          context: {
            formId: long,
            formName: long,
            siteUrl: long,
            postId: long,
            postTitle: long,
            postUrl: long,
            postType: long,
            commentType: long,
            campaign: long,
          },
        },
        NOW,
      );
      const lengths = Object.fromEntries(
        Object.entries(payload.context ?? {}).map(([key, value]) => [key, String(value).length]),
      );
      expect(lengths).toEqual({
        form_id: 255,
        form_name: 1000,
        site_url: 2000,
        post_id: 255,
        post_title: 1000,
        post_url: 2000,
        post_type: 255,
        comment_type: 255,
        campaign: 500,
      });
    });

    it('never sends more than 50 context keys, and keeps the signals', () => {
      const context: Record<string, string> = {};
      for (let i = 0; i < 200; i++) {
        context[`key_${i}`] = 'v';
      }
      const form = new FormData();
      form.set('al_hp_email', '');

      const payload = buildCheckPayload({ context, signals: form }, NOW);
      const keys = Object.keys(payload.context ?? {});
      expect(keys).toHaveLength(LIMITS.contextKeys);
      expect(keys).toContain('honeypot_signals');
      expect(keys).toContain('signal_integrity');
    });

    it('keeps the whole request body bounded for the largest inputs', () => {
      const timings = Array.from({ length: 100000 }, () => [9999, 9999]);
      const signals = {
        al_hp_email: 'x'.repeat(100000),
        activelayer_behavioral_signals: {
          form_submit: NOW,
          keypress_timings: timings,
          click_timings: timings,
          move_timings: timings,
          touch_timings: timings,
          modifier_keys: timings.map((_, i) => i),
          correction_keys: timings.map((_, i) => i),
        },
      };
      const payload = buildCheckPayload(
        { message: 'm'.repeat(1e6), userAgent: 'u'.repeat(1e5), signals },
        NOW,
      );
      expect(JSON.stringify(payload).length).toBeLessThan(80000);
    });
  });

  it('drops context values that are not scalars, and reserved keys', () => {
    const payload = buildCheckPayload(
      {
        context: {
          formId: 7,
          flag: true,
          nested: { a: 1 } as never,
          list: [1] as never,
          empty: null,
          honeypot_signals: 'forged',
          signals_stripped: false,
        },
      },
      NOW,
    );
    expect(payload.context).toEqual({ form_id: '7', flag: 'true' });
  });

  it('accepts snake_case context keys with the same limits', () => {
    const payload = buildCheckPayload({ context: { form_name: 'x'.repeat(5000) } }, NOW);
    expect(String(payload.context?.form_name)).toHaveLength(1000);
  });

  it('only sends a valid IP address', () => {
    expect(buildCheckPayload({ ip: '203.0.113.7' }, NOW).ip).toBe('203.0.113.7');
    expect(buildCheckPayload({ ip: '::ffff:203.0.113.7' }, NOW).ip).toBe('203.0.113.7');
    expect(buildCheckPayload({ ip: 'unknown' }, NOW)).not.toHaveProperty('ip');
  });
});

describe('normalizeWebsiteUrl', () => {
  it('keeps valid URLs and assumes https for bare domains', () => {
    expect(normalizeWebsiteUrl('https://example.com/a?b=c')).toBe('https://example.com/a?b=c');
    expect(normalizeWebsiteUrl(' example.com ')).toBe('https://example.com');
  });

  it('drops what the API would reject', () => {
    expect(normalizeWebsiteUrl('')).toBeUndefined();
    expect(normalizeWebsiteUrl('not a url')).toBeUndefined();
    expect(normalizeWebsiteUrl('javascript://alert(1)')).toBeUndefined();
    expect(normalizeWebsiteUrl('localhost')).toBeUndefined();
    expect(normalizeWebsiteUrl('https://example.com/' + 'a'.repeat(600))).toBeUndefined();
    expect(normalizeWebsiteUrl(42)).toBeUndefined();
  });
});

describe('toUnixSeconds', () => {
  it('accepts dates, seconds and milliseconds', () => {
    expect(toUnixSeconds(new Date(NOW), 0)).toBe(NOW / 1000);
    expect(toUnixSeconds(NOW, 0)).toBe(NOW / 1000);
    expect(toUnixSeconds(NOW / 1000, 0)).toBe(NOW / 1000);
    expect(toUnixSeconds(undefined, NOW)).toBe(NOW / 1000);
    expect(toUnixSeconds(Number.NaN, NOW)).toBe(NOW / 1000);
    expect(toUnixSeconds(-5, NOW)).toBe(NOW / 1000);
  });
});

describe('extractFields', () => {
  it('uses the default field names', () => {
    const form = new FormData();
    form.set('email', ' jane@example.com ');
    form.set('name', 'Jane');
    form.set('message', 'Hi');
    form.set('website', 'example.com');
    expect(extractFields(form)).toEqual({ email: 'jane@example.com', name: 'Jane', message: 'Hi' });
  });

  it('reads nested bodies by dot path and skips blanks', () => {
    const body = { user: { email: 'a@b.co', name: '  ' }, text: 'Hello', site: 'b.co' };
    expect(
      extractFields(body, {
        email: 'user.email',
        name: 'user.name',
        message: 'text',
        websiteUrl: 'site',
      }),
    ).toEqual({ email: 'a@b.co', message: 'Hello', websiteUrl: 'b.co' });
  });

  describe('a field that is not a single value', () => {
    const invalid = (run: () => unknown): string | undefined => {
      try {
        run();
      } catch (error) {
        return (error as ActiveLayerError).code;
      }
      return undefined;
    };

    it('refuses a field that form data holds more than once', () => {
      const form = new FormData();
      form.append('email', 'jane@example.com');
      form.append('message', 'A harmless hello');
      form.append('message', 'Buy cheap pills');
      expect(invalid(() => extractFields(form))).toBe('invalid_field');
      // The first and the last value are both visible to the caller.
      expect(readField(form, 'message')).toEqual(['A harmless hello', 'Buy cheap pills']);
      expect(readField(form, 'email')).toBe('jane@example.com');

      const params = new URLSearchParams('message=one&message=two');
      expect(invalid(() => extractFields(params))).toBe('invalid_field');
    });

    it('refuses a list or an object in a parsed body', () => {
      // What express.urlencoded() makes of a repeated field.
      expect(invalid(() => extractFields({ message: ['one', 'two'] }))).toBe('invalid_field');
      expect(invalid(() => extractFields({ message: ['one'] }))).toBe('invalid_field');
      expect(invalid(() => extractFields({ email: { a: 'b' } }))).toBe('invalid_field');
      expect(invalid(() => extractFields({ name: ['A'] }, { name: ['first', 'name'] }))).toBe(
        'invalid_field',
      );
    });

    it('refuses a file in a mapped field', () => {
      const form = new FormData();
      form.set('message', new Blob(['x']));
      expect(invalid(() => extractFields(form))).toBe('invalid_field');
    });

    it('leaves fields that are not mapped alone', () => {
      const form = new FormData();
      form.append('message', 'Hello');
      form.append('topic', 'a');
      form.append('topic', 'b');
      expect(extractFields(form)).toEqual({ message: 'Hello' });
      expect(extractFields({ message: 'Hello', email: null, tags: ['a', 'b'] })).toEqual({
        message: 'Hello',
      });
    });
  });

  it('can switch a field off', () => {
    expect(extractFields({ email: 'a@b.co', name: 'J' }, { email: false })).toEqual({ name: 'J' });
  });

  it('does not read inherited properties', () => {
    expect(readField({}, 'constructor')).toBeUndefined();
    expect(readField({ a: {} }, 'a.constructor')).toBeUndefined();
  });
});

describe('length limits and Unicode', () => {
  const emoji = '\u{1F600}'; // two UTF-16 code units

  it('drops a character that straddles the limit instead of cutting it in half', () => {
    // The pair occupies positions 254 and 255: only its first half would fit.
    const name = 'a'.repeat(LIMITS.name - 1) + emoji + 'tail';
    const payload = buildCheckPayload({ name });
    expect(payload.name).toBe('a'.repeat(LIMITS.name - 1));
    expect(toWellFormed(payload.name ?? '')).toBe(payload.name);
  });

  it('keeps a character that ends exactly at the limit', () => {
    const name = 'a'.repeat(LIMITS.name - 2) + emoji + 'tail';
    expect(buildCheckPayload({ name }).name).toBe('a'.repeat(LIMITS.name - 2) + emoji);
  });

  it('applies to the message, the user agent and context values', () => {
    const payload = buildCheckPayload({
      message: 'm'.repeat(LIMITS.message - 1) + emoji,
      userAgent: 'u'.repeat(LIMITS.userAgent - 1) + emoji,
      context: { formName: 'f'.repeat(999) + emoji, custom: 'c'.repeat(499) + emoji },
    });
    expect(payload.message).toBe('m'.repeat(LIMITS.message - 1));
    expect(payload.user_agent).toBe('u'.repeat(LIMITS.userAgent - 1));
    expect(payload.context).toMatchObject({ form_name: 'f'.repeat(999), custom: 'c'.repeat(499) });
  });

  it('produces JSON without a lone surrogate escape', () => {
    const body = JSON.stringify(
      buildCheckPayload({
        name: 'a'.repeat(LIMITS.name - 1) + emoji,
        message: 'broken \uD83D input',
      }),
    );
    expect(body).not.toMatch(/\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f])/i);
    expect(body).not.toMatch(/(?<!\\ud[89ab][0-9a-f]{2})\\ud[c-f][0-9a-f]{2}/i);
    expect((JSON.parse(body) as { message: string }).message).toBe('broken \uFFFD input');
  });
});

describe('truncate', () => {
  it('leaves short text alone and never returns more than the limit', () => {
    expect(truncate('abc', 5)).toBe('abc');
    expect(truncate('abcdef', 5)).toBe('abcde');
    expect(truncate('abc', 0)).toBe('');
  });

  it('does not split a surrogate pair', () => {
    expect(truncate('ab\u{1F600}', 3)).toBe('ab');
    expect(truncate('ab\u{1F600}', 4)).toBe('ab\u{1F600}');
    expect(truncate('\u{1F600}', 1)).toBe('');
  });

  it('replaces lone surrogates, wherever they are', () => {
    expect(truncate('a\uD83Db', 10)).toBe('a\uFFFDb');
    expect(truncate('a\uDE00b', 10)).toBe('a\uFFFDb');
    expect(toWellFormed('\u{1F600}')).toBe('\u{1F600}');
  });
});
