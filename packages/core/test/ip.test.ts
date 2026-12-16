import { afterEach, describe, expect, it, vi } from 'vitest';
import { isIP, isIPv4, isIPv6, normalizeIp, resolveClientIp } from '../src/ip';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('IP validation', () => {
  it('recognises IPv4', () => {
    expect(isIPv4('203.0.113.7')).toBe(true);
    expect(isIPv4('0.0.0.0')).toBe(true);
    expect(isIPv4('256.1.1.1')).toBe(false);
    expect(isIPv4('1.2.3')).toBe(false);
    expect(isIPv4('1.2.3.4.5')).toBe(false);
    expect(isIPv4('01.2.3.4')).toBe(false);
  });

  it('recognises IPv6', () => {
    for (const ip of [
      '::1',
      '::',
      '2001:db8::1',
      '2001:db8:0:0:0:0:0:1',
      'fe80::1',
      '::ffff:192.0.2.1',
      '2001:db8::192.0.2.1',
    ]) {
      expect(isIPv6(ip), ip).toBe(true);
    }
    for (const ip of [
      '2001:db8',
      '2001:db8:::1',
      '1:2:3:4:5:6:7:8:9',
      'gggg::1',
      '1::2::3',
      '',
      ':',
      '12345::1',
    ]) {
      expect(isIPv6(ip), ip).toBe(false);
    }
    expect(isIP('unknown')).toBe(false);
  });

  it('normalises what proxies write', () => {
    expect(normalizeIp(' 203.0.113.7 ')).toBe('203.0.113.7');
    expect(normalizeIp('203.0.113.7:51234')).toBe('203.0.113.7');
    expect(normalizeIp('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(normalizeIp('[2001:db8::1]')).toBe('2001:db8::1');
    expect(normalizeIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(normalizeIp('fe80::1%eth0')).toBe('fe80::1');
    expect(normalizeIp('unknown')).toBeNull();
    expect(normalizeIp('<script>')).toBeNull();
    expect(normalizeIp('')).toBeNull();
    expect(normalizeIp(null)).toBeNull();
    expect(normalizeIp(undefined)).toBeNull();
  });
});

describe('resolveClientIp', () => {
  const h = (init: Record<string, string>): Headers => new Headers(init);

  describe("'cloudflare'", () => {
    it('believes cf-connecting-ip and nothing else', () => {
      expect(
        resolveClientIp(
          h({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '10.0.0.1, 172.16.0.1' }),
          { trustedProxy: 'cloudflare' },
        ),
      ).toBe('203.0.113.7');
    });

    it('ignores a forged x-forwarded-for when the Cloudflare header is missing', () => {
      expect(
        resolveClientIp(h({ 'x-forwarded-for': '1.2.3.4' }), {
          trustedProxy: 'cloudflare',
          remoteAddress: '198.51.100.9',
        }),
      ).toBe('198.51.100.9');
      expect(
        resolveClientIp(h({ 'x-forwarded-for': '1.2.3.4' }), { trustedProxy: 'cloudflare' }),
      ).toBeNull();
    });

    it('handles IPv6 visitors', () => {
      expect(
        resolveClientIp(h({ 'cf-connecting-ip': '2001:db8::7' }), { trustedProxy: 'cloudflare' }),
      ).toBe('2001:db8::7');
    });
  });

  describe("'vercel'", () => {
    it('prefers the Vercel header, then x-real-ip, then x-forwarded-for', () => {
      expect(
        resolveClientIp(
          h({
            'x-vercel-forwarded-for': '203.0.113.7',
            'x-real-ip': '10.0.0.2',
            'x-forwarded-for': '10.0.0.3',
          }),
          { trustedProxy: 'vercel' },
        ),
      ).toBe('203.0.113.7');
      expect(
        resolveClientIp(h({ 'x-real-ip': '203.0.113.8', 'x-forwarded-for': '10.0.0.3' }), {
          trustedProxy: 'vercel',
        }),
      ).toBe('203.0.113.8');
      expect(
        resolveClientIp(h({ 'x-forwarded-for': '203.0.113.9, 76.76.21.21' }), {
          trustedProxy: 'vercel',
        }),
      ).toBe('203.0.113.9');
    });
  });

  describe('a number of trusted proxies', () => {
    const headers = h({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7, 10.0.0.1' });

    it('counts from the right, so forged entries on the left are ignored', () => {
      expect(resolveClientIp(headers, { trustedProxy: 1 })).toBe('10.0.0.1');
      expect(resolveClientIp(headers, { trustedProxy: 2 })).toBe('203.0.113.7');
    });

    it('stops at the leftmost entry', () => {
      expect(resolveClientIp(headers, { trustedProxy: 9 })).toBe('6.6.6.6');
    });

    it('uses the socket address when there are no proxies or no header', () => {
      expect(resolveClientIp(headers, { trustedProxy: 0, remoteAddress: '198.51.100.9' })).toBe(
        '198.51.100.9',
      );
      expect(resolveClientIp(h({}), { trustedProxy: 1, remoteAddress: '198.51.100.9' })).toBe(
        '198.51.100.9',
      );
    });
  });

  describe('a custom header', () => {
    it('reads the named header, case-insensitively', () => {
      expect(
        resolveClientIp(h({ 'fly-client-ip': '203.0.113.7' }), {
          trustedProxy: { header: 'Fly-Client-IP' },
        }),
      ).toBe('203.0.113.7');
    });

    it('falls back to the socket address', () => {
      expect(
        resolveClientIp(h({}), { trustedProxy: { header: 'x-client-ip' }, remoteAddress: '::1' }),
      ).toBe('::1');
    });
  });

  describe("'none'", () => {
    it('never reads headers', () => {
      const headers = h({ 'x-forwarded-for': '1.2.3.4', 'cf-connecting-ip': '5.6.7.8' });
      expect(
        resolveClientIp(headers, { trustedProxy: 'none', remoteAddress: '::ffff:198.51.100.9' }),
      ).toBe('198.51.100.9');
      expect(resolveClientIp(headers, { trustedProxy: 'none' })).toBeNull();
    });
  });

  describe("'auto' (default)", () => {
    const forged = h({
      'x-forwarded-for': '6.6.6.6, 10.0.0.1',
      'x-real-ip': '6.6.6.6',
      'cf-ray': '8f1a2b3c4d5e6f70-AMS',
      'cf-connecting-ip': '6.6.6.6',
      'true-client-ip': '6.6.6.6',
      'x-vercel-forwarded-for': '6.6.6.6',
      forwarded: 'for=6.6.6.6',
    });

    it('believes no header a visitor could have written', () => {
      expect(resolveClientIp(forged)).toBeNull();
      expect(resolveClientIp(forged, { trustedProxy: 'auto' })).toBeNull();
    });

    it('uses the peer address', () => {
      expect(resolveClientIp(forged, { remoteAddress: '198.51.100.9' })).toBe('198.51.100.9');
      expect(resolveClientIp(h({}), { remoteAddress: '::ffff:198.51.100.9' })).toBe('198.51.100.9');
      expect(resolveClientIp(h({}))).toBeNull();
    });

    it('uses the Vercel headers on Vercel, which Vercel overwrites', () => {
      vi.stubEnv('VERCEL', '1');
      expect(
        resolveClientIp(
          h({ 'x-vercel-forwarded-for': '203.0.113.7', 'x-forwarded-for': '6.6.6.6' }),
        ),
      ).toBe('203.0.113.7');
      expect(resolveClientIp(h({ 'x-forwarded-for': '203.0.113.7' }))).toBe('203.0.113.7');
    });

    it('does not take any other value of VERCEL for the platform', () => {
      vi.stubEnv('VERCEL', 'false');
      expect(resolveClientIp(h({ 'x-vercel-forwarded-for': '6.6.6.6' }))).toBeNull();
    });
  });

  describe('opting in to forwarding headers', () => {
    const headers = {
      'x-forwarded-for': '6.6.6.6, 203.0.113.7',
      'cf-connecting-ip': '203.0.113.8',
    };

    it('reads x-forwarded-for only with a number of proxies', () => {
      expect(resolveClientIp(headers)).toBeNull();
      expect(resolveClientIp(headers, { trustedProxy: 1 })).toBe('203.0.113.7');
    });

    it("reads cf-connecting-ip only with 'cloudflare'", () => {
      expect(resolveClientIp(headers, { remoteAddress: '198.51.100.9' })).toBe('198.51.100.9');
      expect(resolveClientIp(headers, { trustedProxy: 'cloudflare' })).toBe('203.0.113.8');
    });
  });

  it('reads Node.js header records, including repeated headers', () => {
    expect(
      resolveClientIp({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }, { trustedProxy: 2 }),
    ).toBe('203.0.113.7');
    expect(
      resolveClientIp({ 'x-forwarded-for': ['203.0.113.7', '10.0.0.1'] }, { trustedProxy: 1 }),
    ).toBe('10.0.0.1');
  });
});
