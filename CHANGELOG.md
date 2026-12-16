# Changelog

Each package keeps its own changelog, maintained by [Changesets](https://github.com/changesets/changesets):

- [`@activelayer/signals`](packages/signals/CHANGELOG.md)
- [`@activelayer/core`](packages/core/CHANGELOG.md)
- [`@activelayer/next`](packages/next/CHANGELOG.md)
- [`@activelayer/express`](packages/express/CHANGELOG.md)

## 0.1.0

Initial release of the four packages:

- `@activelayer/signals`: browser collector for the honeypot, behavioral and environment signals, with a standalone script build.
- `@activelayer/core`: typed, `fetch`-only client for the check, comment check, feedback and key verification endpoints. Fails open by default with a 2 second timeout.
- `@activelayer/next`: `checkSubmission()` for Server Actions, `withActiveLayer()` for Route Handlers, the `notSpam()` Zod helper and the `<ActiveLayerSignals />` component.
- `@activelayer/express`: `protect()` middleware.
