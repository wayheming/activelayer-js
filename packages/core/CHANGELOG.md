# @activelayer/core

## 0.1.3

### Patch Changes

- @activelayer/signals@0.1.3

## 0.1.2

### Patch Changes

- Docs: `trustedProxy: 'auto'` recognises Vercel by its `VERCEL` system environment variable. Projects that have system environment variables disabled must enable them or set `trustedProxy: 'vercel'`.

## 0.1.1

### Patch Changes

Fixes from the review of 0.1.0.

- Client IP: no forwarding header is trusted by default any more. `resolveClientIp()` and `trustedProxy: 'auto'` now use the peer address, or the headers Vercel overwrites when the app runs on Vercel. `x-forwarded-for`, `x-real-ip` and `cf-connecting-ip` are only read when `trustedProxy` opts in. **If you relied on the old default behind your own proxy, set `trustedProxy`.**
- A submission that repeats a checked field, or sends a list or object for one, is rejected without asking the API (`isSpam: true`, `error.code === 'invalid_field'`). `readField()` returns all values of a repeated field.
- Length limits no longer cut a surrogate pair in half; `truncate()` and `toWellFormed()` are exported.
- An `onError` callback that throws or returns a rejected promise can no longer change the outcome of a check; `callSafely()` is exported.
- The timeout covers reading the response body, also with a `fetch` implementation that ignores the abort signal.
- `checkSubmission()` takes a `signals` option to read the signal fields from another source.

## 0.1.0

### Minor Changes

- Initial release.
