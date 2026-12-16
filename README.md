# ActiveLayer JavaScript SDKs

Invisible spam protection for Node.js and Next.js forms, powered by the [ActiveLayer](https://activelayer.com) API. A submission is checked on your server and rejected when it is spam. No CAPTCHAs, no puzzles, nothing for your visitors to do.

## Packages

| Package                                    | What it is                                                                                                                                                    |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@activelayer/next`](packages/next)       | Next.js App Router: `checkSubmission()` for Server Actions, `withActiveLayer()` for Route Handlers, a Zod helper, and the `<ActiveLayerSignals />` component. |
| [`@activelayer/express`](packages/express) | `protect()` middleware for Express, also usable from Fastify.                                                                                                 |
| [`@activelayer/core`](packages/core)       | Typed, `fetch`-only API client for Node.js, Edge runtimes and Bun. The other packages build on it.                                                            |
| [`@activelayer/signals`](packages/signals) | Browser collector for the honeypot, behavioral and environment signals. Also ships as one standalone script for stacks without a bundler.                     |

## How it works

1. **In the browser**, `@activelayer/signals` adds three off-screen fields to your form and fills them in. This step is optional, but it makes detection considerably better.
2. **On your server**, you pass the submission to ActiveLayer before you act on it. The answer is `{ isSpam, detectionId }`.
3. **If ActiveLayer cannot be reached** within 2 seconds, the check fails open and the submission goes through. Your forms never depend on our uptime.

## Quick start (Next.js)

```sh
npm install @activelayer/next
```

```sh
# .env.local
ACTIVELAYER_API_KEY=your-api-key
```

```tsx
// app/contact/page.tsx
import { ActiveLayerSignals } from '@activelayer/next/client';
import { send } from './actions';

export default function ContactPage() {
  return (
    <form action={send}>
      <input name="email" type="email" required />
      <textarea name="message" required />
      <ActiveLayerSignals />
      <button type="submit">Send</button>
    </form>
  );
}
```

```ts
// app/contact/actions.ts
'use server';

import { checkSubmission } from '@activelayer/next';

export async function send(formData: FormData) {
  const { isSpam } = await checkSubmission(formData, {
    fields: { email: 'email', message: 'message' },
    type: 'form',
  });

  if (isSpam) {
    return { error: 'Your message could not be sent.' };
  }

  // Deliver the message.
}
```

For Express, see [`@activelayer/express`](packages/express). For anything else that runs JavaScript on the server, see [`@activelayer/core`](packages/core). Complete apps are in [`examples/`](examples).

Building with a coding assistant? Point it at [`llms.txt`](llms.txt).

## Two things to get right

- **The API key is a secret.** Keep it in an environment variable on the server. Never put it in client code or in a `NEXT_PUBLIC_` variable.
- **Send the visitor's IP address, from a source the visitor cannot write.** No forwarding header (`x-forwarded-for`, `cf-connecting-ip`) is believed by default, because anyone can send one. On Vercel the address is read for you; when you host the app yourself, set `trustedProxy` to what sits in front of it (for example `1` for one reverse proxy). Without it a check carries no IP and is judged by your server's address. See [Client IP](packages/core/README.md#client-ip).

## Development

This is a [pnpm](https://pnpm.io) workspace. Working on the SDKs needs Node.js 22.12 or newer; the published packages run on older versions (see each package).

```sh
corepack enable
pnpm install
pnpm build         # build every package
pnpm test          # unit tests (Vitest)
pnpm test:e2e      # browser smoke test of @activelayer/signals (Playwright)
pnpm typecheck
pnpm lint
pnpm format:check
```

The browser test needs Chromium once: `pnpm --filter @activelayer/signals exec playwright install chromium`.

## Releasing

Versions and changelogs are managed with [Changesets](https://github.com/changesets/changesets). Packages are published to npm under the `@activelayer` scope by the release workflow; nobody publishes from a laptop.

1. **Describe the change.** In the pull request that changes a package, run `pnpm changeset`, pick the packages and the bump (patch, minor or major), and write one line for the changelog. Commit the generated file in `.changeset/`.
2. **Merge to `main`.** The release workflow opens (or updates) a pull request titled **Version Packages**. It applies the pending changesets: it bumps the versions, updates each package's `CHANGELOG.md`, and removes the changeset files.
3. **Merge the Version Packages pull request.** The workflow runs again, finds versions that are not on npm yet, builds, and publishes them with `--access public` and [provenance](https://docs.npmjs.com/generating-provenance-statements). It also creates the git tags and GitHub releases.

A version that is set in a `package.json` but not yet on npm is published by the same step, without a changeset. `0.1.1` and `0.1.2` were prepared that way: the versions and changelog entries were written by hand in the pull request.

### One-time setup

- **npm trusted publishing (preferred).** For each of the four packages on npmjs.com, add a trusted publisher: GitHub Actions, this repository, workflow file `release.yml`. The workflow then publishes with a short-lived OIDC token and no stored secret. A package must exist on npm before a trusted publisher can be added to it, so the very first publish of each package needs the token below.
- **`NPM_TOKEN` (fallback).** A granular npm access token with read and write access to the `@activelayer` scope, stored as the repository secret `NPM_TOKEN`. The workflow uses it when it is set. Remove the secret once trusted publishing is configured.
- **Repository settings.** Under Settings → Actions → General, allow GitHub Actions to create and approve pull requests, so the workflow can open the Version Packages pull request.

## License

[MIT](LICENSE) © Awesome Motive, Inc.
