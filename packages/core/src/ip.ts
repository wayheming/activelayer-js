/**
 * Client IP resolution.
 *
 * The IP address is one of the inputs of a spam check. Two things can go
 * wrong with it: the address of your own proxy is sent instead of the
 * visitor's, or a header the visitor wrote is believed. A request header is
 * only evidence of the visitor's address when something you trust wrote it,
 * so nothing is read from forwarding headers unless you say what sits in
 * front of the app with `trustedProxy`.
 */

/**
 * What sits in front of the app, and therefore what to believe.
 *
 * - `'auto'` (default): on Vercel, the address Vercel reports. Anywhere else,
 *   the address of the TCP peer (`remoteAddress`) and no header at all.
 *   Vercel is recognised by its `VERCEL` system environment variable; a
 *   project that has system environment variables disabled must enable them
 *   or use `'vercel'`.
 * - `'vercel'`: the app runs on Vercel, which overwrites its forwarding
 *   headers on every request.
 * - `'cloudflare'`: read `cf-connecting-ip`. Only use it when requests can
 *   reach the app through your Cloudflare zone and no other way: a Cloudflare
 *   Tunnel with no public access to the origin, or Authenticated Origin Pulls
 *   with a certificate of your zone or hostname. Without that, anyone who
 *   finds the origin can send the header themselves. Allowing Cloudflare's IP
 *   ranges is not enough, because they are shared by all Cloudflare customers.
 * - a number `n`: there are `n` reverse proxies you control in front of the
 *   app, each appending to `x-forwarded-for` (the meaning of Express'
 *   numeric `trust proxy`). The app must not be reachable around them.
 * - `{ header }`: your proxy overwrites this header with the client address.
 * - `'none'`: the app is reached directly; only the peer address is used.
 */
export type TrustedProxy = 'auto' | 'vercel' | 'cloudflare' | 'none' | number | { header: string };

export interface ResolveClientIpOptions {
  trustedProxy?: TrustedProxy;
  /** Address of the TCP peer (for example `req.socket.remoteAddress`), when the platform exposes it. */
  remoteAddress?: string | null;
}

/** Anything headers can be read from: a `Headers` object or a Node.js header record. */
export type HeadersLike =
  { get(name: string): string | null } | Record<string, string | string[] | undefined>;

function readHeader(headers: HeadersLike, name: string): string | null {
  if (!headers) {
    return null;
  }
  if (typeof (headers as { get?: unknown }).get === 'function') {
    return (headers as { get(name: string): string | null }).get(name);
  }
  const record = headers as Record<string, string | string[] | undefined>;
  const value = record[name] ?? record[name.toLowerCase()];
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  return value ?? null;
}

const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isIPv4(value: string): boolean {
  return IPV4_PATTERN.test(value);
}

export function isIPv6(value: string): boolean {
  if (value.length < 2 || value.length > 45 || !/^[0-9a-fA-F:.]+$/.test(value)) {
    return false;
  }

  let address = value;
  let groupsNeeded = 8;

  // An embedded IPv4 tail (::ffff:192.0.2.1) takes the place of two groups.
  const lastColon = address.lastIndexOf(':');
  if (address.includes('.')) {
    if (lastColon === -1 || !isIPv4(address.slice(lastColon + 1))) {
      return false;
    }
    address = address.slice(0, lastColon + 1) + '0:0';
  }

  const halves = address.split('::');
  if (halves.length > 2) {
    return false;
  }

  const groups = (part: string): string[] | null => {
    if (part === '') {
      return [];
    }
    const list = part.split(':');
    return list.every((group) => /^[0-9a-fA-F]{1,4}$/.test(group)) ? list : null;
  };

  const head = groups(halves[0] as string);
  const tail = halves.length === 2 ? groups(halves[1] as string) : [];
  if (!head || !tail) {
    return false;
  }

  if (halves.length === 2) {
    // "::" stands for at least one group of zeros.
    groupsNeeded -= 1;
    return head.length + tail.length <= groupsNeeded;
  }
  return head.length === groupsNeeded;
}

export function isIP(value: string): boolean {
  return isIPv4(value) || isIPv6(value);
}

/**
 * Clean up an address as proxies write it: trims it, drops a port and IPv6
 * brackets, and unwraps IPv4-mapped IPv6. Returns `null` when what is left is
 * not an IP address.
 */
export function normalizeIp(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  let ip = value.trim().replace(/^"|"$/g, '');
  if (ip === '' || ip.length > 64) {
    return null;
  }

  // [2001:db8::1]:443
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracketed) {
    ip = bracketed[1] as string;
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    // 192.0.2.1:443
    ip = ip.slice(0, ip.lastIndexOf(':'));
  }

  // Drop an IPv6 zone index (fe80::1%eth0).
  const zone = ip.indexOf('%');
  if (zone !== -1) {
    ip = ip.slice(0, zone);
  }

  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) {
    ip = mapped[1] as string;
  }

  return isIP(ip) ? ip : null;
}

/** The valid addresses of a comma-separated header such as `x-forwarded-for`, in order. */
function parseList(value: string | null): string[] {
  if (!value) {
    return [];
  }
  const out: string[] = [];
  for (const part of value.split(',')) {
    const ip = normalizeIp(part);
    if (ip) {
      out.push(ip);
    }
  }
  return out;
}

function first(headers: HeadersLike, name: string): string | null {
  return parseList(readHeader(headers, name))[0] ?? null;
}

/**
 * Vercel sets the system environment variable `VERCEL=1` in its build and
 * runtime environment. It is the only sign of the platform that a visitor
 * cannot fake. A project can switch system environment variables off; the
 * platform then goes unrecognised, `'auto'` falls back to the peer address,
 * and the project has to enable them or set `trustedProxy: 'vercel'`.
 *
 * @see https://vercel.com/docs/environment-variables/system-environment-variables#vercel
 */
function runsOnVercel(): boolean {
  try {
    return typeof process !== 'undefined' && !!process.env && process.env.VERCEL === '1';
  } catch {
    return false;
  }
}

/** Vercel overwrites these on every request, so a visitor cannot set them. */
function fromVercel(headers: HeadersLike): string | null {
  return (
    first(headers, 'x-vercel-forwarded-for') ??
    first(headers, 'x-real-ip') ??
    first(headers, 'x-forwarded-for')
  );
}

/**
 * Work out the visitor's IP address.
 *
 * By default no forwarding header is trusted: the result is the peer address
 * (`remoteAddress`), or the address Vercel reports when the app runs there.
 * Headers such as `x-forwarded-for` and `cf-connecting-ip` are only read when
 * `trustedProxy` says that a proxy of yours writes them.
 *
 * Returns `null` when no address can be determined. Leave the `ip` out of the
 * check in that case rather than guessing. The API then uses the address the
 * check itself came from, which is your server, for every visitor.
 */
export function resolveClientIp(
  headers: HeadersLike,
  options: ResolveClientIpOptions = {},
): string | null {
  const trusted = options.trustedProxy ?? 'auto';
  const remote = normalizeIp(options.remoteAddress);

  if (trusted === 'none' || trusted === 0) {
    return remote;
  }

  if (trusted === 'cloudflare') {
    return first(headers, 'cf-connecting-ip') ?? remote;
  }

  if (trusted === 'vercel') {
    return fromVercel(headers) ?? remote;
  }

  if (typeof trusted === 'number') {
    // Each trusted proxy appended the address it received the request from,
    // so the client is `n` entries from the right. Entries further left were
    // written by the client and are ignored.
    const hops = Math.floor(trusted);
    if (!Number.isFinite(hops) || hops < 0) {
      return remote;
    }
    const chain = parseList(readHeader(headers, 'x-forwarded-for'));
    if (chain.length === 0) {
      return remote;
    }
    return chain[Math.max(chain.length - hops, 0)] ?? remote;
  }

  if (typeof trusted === 'object' && trusted !== null) {
    return first(headers, String(trusted.header).toLowerCase()) ?? remote;
  }

  // 'auto': a platform that overwrites its headers, or the peer. Never a
  // header that a visitor could have written.
  if (runsOnVercel()) {
    return fromVercel(headers) ?? remote;
  }
  return remote;
}
