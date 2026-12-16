---
'@activelayer/next': patch
---

Fix the quick start in the README: with React 19 types, a Server Action that returns an error cannot be bound to `<form action>` directly. The example now goes through `useActionState` and renders the returned error. The README snippets are type-checked in CI. The Client IP section states when a numeric `trustedProxy` is safe to use.
