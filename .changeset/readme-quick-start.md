---
'@activelayer/next': patch
---

Fix the quick start in the README. With React 19 types, a Server Action that returns an error cannot be bound to `<form action>` directly: the React 19 example now goes through `useActionState`, renders the returned error and keeps the submitted values. A second example, a direct action that ends in a `redirect()`, covers Next.js 14 and React 18, where `useActionState` does not exist; it leaves out `<ActiveLayerSignals />`, which the README now says is not supported on Next.js 14 yet. The README snippets are type-checked in CI against the React 18 and React 19 types. The Client IP section states when a numeric `trustedProxy` is safe to use.
