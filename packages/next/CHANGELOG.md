# @activelayer/next

## 0.1.3

### Patch Changes

- e8d9fe8: Fix the quick start in the README. With React 19 types, a Server Action that returns an error cannot be bound to `<form action>` directly: the React 19 example now goes through `useActionState`, renders the returned error and keeps the submitted values. A second example, a direct action that ends in a `redirect()`, covers Next.js 14 and React 18, where `useActionState` does not exist; it leaves out `<ActiveLayerSignals />`, which the README now says is not supported on Next.js 14 yet. The README snippets are type-checked in CI against the React 18 and React 19 types. The Client IP section states when a numeric `trustedProxy` is safe to use.
- @activelayer/core@0.1.3
  - @activelayer/signals@0.1.3

## 0.1.2

### Patch Changes

- `safeParseNotSpam()` and `notSpam()` now reject a submission whose raw `formData` holds a checked field (`email`, `name`, `message`, or what `fields` maps) more than once, with `error.code === 'invalid_field'` and without asking the API. `Object.fromEntries()` hid the repetition from the parsed data. This is the rule `withActiveLayer()` already applied.
- `safeParseNotSpam()` uses its input as the raw submission when the input is a `FormData` or `URLSearchParams` and no `formData` option is given.
- Docs and the one-time warning: on Vercel with system environment variables disabled, enable them or set `trustedProxy: 'vercel'`.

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
