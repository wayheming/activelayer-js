# @activelayer/next

## 0.1.1

### Patch Changes

Fixes from the review of 0.1.0.

- Client IP: no forwarding header is trusted by default any more. On Vercel nothing changes. **A self-hosted app must set `trustedProxy`** (or pass `ip`); otherwise the check is sent without a visitor IP, and a warning is logged once.
- `failOpen` and `timeoutMs` passed to a single call now apply to that call, also on helpers from `createActiveLayer()` and with a shared `client`.
- A request that repeats a checked field is rejected (`422` from `withActiveLayer()`) without asking the API.
- New `safeParseNotSpam()`: validates with your schema first and checks only data that parsed. Use it with Zod 3, where the `notSpam()` refinement also runs on invalid input.
- New `@activelayer/next/styles.css` and `<ActiveLayerSignals inlineStyle={false} />` for a Content Security Policy that blocks inline styles. The component also hides its fields through the CSSOM once it runs.

## 0.1.0

### Minor Changes

- Initial release.
