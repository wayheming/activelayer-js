# @activelayer/express

## 0.1.3

### Patch Changes

- @activelayer/core@0.1.3

## 0.1.2

### Patch Changes

- Docs: with Vercel system environment variables disabled, use `trustedProxy: 'vercel'` instead of `'auto'`.
- Updated dependency `@activelayer/core`.

## 0.1.1

### Patch Changes

Fixes from the review of 0.1.0.

- A logging callback (`onError`) that throws or rejects no longer turns the missing-body warning, or a check that fails open, into an error response.
- A request that repeats a checked field (which `express.urlencoded()` turns into a list) is rejected without asking the API.
- `trustedProxy: 'auto'` no longer reads forwarding headers. The default (`req.ip`) is unchanged.

## 0.1.0

### Minor Changes

- Initial release.
