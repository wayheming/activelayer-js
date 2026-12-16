import { describe, expect, it } from 'vitest';
import { LIMITS, buildCheckPayload, normalizeWebsiteUrl, toUnixSeconds } from '../src/payload';
import { extractFields, readField } from '../src/source';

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

  it('reads nested bodies by dot path and skips files and blanks', () => {
    const body = { user: { email: 'a@b.co', name: '  ' }, text: 'Hello', site: 'b.co' };
    expect(
      extractFields(body, {
        email: 'user.email',
        name: 'user.name',
        message: 'text',
        websiteUrl: 'site',
      }),
    ).toEqual({ email: 'a@b.co', message: 'Hello', websiteUrl: 'b.co' });

    const form = new FormData();
    form.set('message', new Blob(['x']));
    expect(extractFields(form)).toEqual({});
  });

  it('can switch a field off', () => {
    expect(extractFields({ email: 'a@b.co', name: 'J' }, { email: false })).toEqual({ name: 'J' });
  });

  it('does not read inherited properties', () => {
    expect(readField({}, 'constructor')).toBeUndefined();
    expect(readField({ a: {} }, 'a.constructor')).toBeUndefined();
  });
});
