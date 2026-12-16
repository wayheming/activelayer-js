# Changelog

Each package keeps its own changelog, maintained by [Changesets](https://github.com/changesets/changesets):

- [`@activelayer/signals`](packages/signals/CHANGELOG.md)
- [`@activelayer/core`](packages/core/CHANGELOG.md)
- [`@activelayer/next`](packages/next/CHANGELOG.md)
- [`@activelayer/express`](packages/express/CHANGELOG.md)

## 0.1.2

- **Next.js, Zod helpers.** `safeParseNotSpam()` and `notSpam()` reject a submission whose raw form data repeats a checked field, as `withActiveLayer()` already did.
- **Docs.** `trustedProxy: 'auto'` needs Vercel's system environment variables to recognise Vercel; projects that disabled them must enable them or set `trustedProxy: 'vercel'`.

## 0.1.1

Fixes from the review of 0.1.0, in all four packages. The details are in each package's changelog.

- **Client IP.** No forwarding header is trusted by default. On Vercel the address is still read for you; a self-hosted app has to set `trustedProxy`. The Cloudflare preset is documented as requiring authenticated ingress.
- **Repeated fields.** A submission that repeats a checked field is rejected before the check and before your code runs.
- **Next.js.** Per-call `failOpen` and `timeoutMs` are honoured; new `safeParseNotSpam()` for validate-first with any Zod version.
- **Content Security Policy.** A stylesheet for the signal fields, for policies that block inline styles.
- **Robustness.** Unicode-safe length limits, logging callbacks that cannot break fail-open, and a timeout that covers the response body.

## 0.1.0

Initial release of the four packages:

- `@activelayer/signals`: browser collector for the honeypot, behavioral and environment signals, with a standalone script build.
- `@activelayer/core`: typed, `fetch`-only client for the check, comment check, feedback and key verification endpoints. Fails open by default with a 2 second timeout.
- `@activelayer/next`: `checkSubmission()` for Server Actions, `withActiveLayer()` for Route Handlers, the `notSpam()` Zod helper and the `<ActiveLayerSignals />` component.
- `@activelayer/express`: `protect()` middleware.
