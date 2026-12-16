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

```ts
// app/contact/actions.ts
'use server';

import { checkSubmission } from '@activelayer/next';

export type ContactState = {
  error?: string;
  sent?: boolean;
  values?: { email: string; message: string }; // handed back when the form is rejected
};

export async function send(_previous: ContactState, formData: FormData): Promise<ContactState> {
  const { isSpam } = await checkSubmission(formData, {
    fields: { email: 'email', message: 'message' },
    type: 'form',
    expectSignals: true,
  });

  if (isSpam) {
    return {
      error: 'Your message could not be sent.',
      values: {
        email: String(formData.get('email') ?? ''),
        message: String(formData.get('message') ?? ''),
      },
    };
  }

  // Deliver the message.
  return { sent: true };
}
```

<!-- snippet-check: react 19 -->

```tsx
// app/contact/contact-form.tsx
'use client';

import { ActiveLayerSignals } from '@activelayer/next/client';
import { useActionState } from 'react';
import { send } from './actions';

export function ContactForm() {
  const [state, action] = useActionState(send, {});

  return (
    <form action={action}>
      <input name="email" type="email" required defaultValue={state.values?.email} />
      <textarea name="message" required defaultValue={state.values?.message} />
      <ActiveLayerSignals />
      {state.error ? <p role="alert">{state.error}</p> : null}
      {state.sent ? <p role="status">Thank you.</p> : null}
      <button type="submit">Send</button>
    </form>
  );
}
```

Render `<ContactForm />` from `app/contact/page.tsx`.

**This example needs React 19 (Next.js 15 or later).** `useActionState` does not exist in React 18. On Next.js 14, bind the action to the form directly and end it with a `redirect()`, and leave `<ActiveLayerSignals />` out, which is not supported on Next.js 14 yet ([#8](https://github.com/wayheming/activelayer-js/issues/8)): the [`@activelayer/next` README](packages/next#nextjs-14-and-react-18-a-direct-action-and-a-redirect) has that version in full.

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

Versions and changelogs are managed with [Changesets](https://github.com/changesets/changesets). Packages are published to npm under the `@activelayer` scope by the **Release** workflow, which a maintainer starts by hand. Nothing is published on a push, and nobody publishes from a laptop.

The four packages are released together and always share one version. Changesets is configured with a `fixed` group, so a changeset that names a single package still moves all four to the same new version; the ones without changes of their own get a version bump only. `pnpm test:release` checks this, and it runs in CI.

1. **Describe the change.** In the pull request that changes a package, run `pnpm changeset`, pick the packages and the bump (patch, minor or major), and write one line for the changelog. Commit the generated file in `.changeset/`.
2. **Merge to `main`.** The **Version Packages** workflow opens (or updates) a pull request with that title. It applies the pending changesets: it bumps the versions, updates each package's `CHANGELOG.md`, and removes the changeset files. This workflow cannot publish.
3. **Merge the Version Packages pull request,** and wait for CI to pass on the resulting commit on `main`. Pull requests opened by a workflow do not start CI on their own; close and reopen the pull request to run it there.
4. **Start the release.** Under Actions → Release → Run workflow, keep the branch on `main` and enter the version (for example `0.1.3`) and the full SHA of the commit on `main` to publish.

The Release workflow then:

- refuses to run from any branch but `main`, or when `main` is no longer at the SHA you entered;
- checks that all four packages are at the version you entered and that no changeset is left;
- requires the three CI jobs (Node 22, Node 24, Chromium) to have passed on that exact commit;
- shows the version, the commit and the packages it will publish in the run summary;
- builds and packs the tarballs in a job without credentials;
- publishes those tarballs with `--access public` and [provenance](https://docs.npmjs.com/generating-provenance-statements), in a job that does nothing else. Versions that are on npm already are skipped, so a run that failed halfway can be started again;
- creates the tag `v<version>` and a GitHub release.

If you add approvers to the `npm-publish` environment, the publish job waits for one of them after the summary is shown.

### One-time setup

- **npm trusted publishing (preferred).** For each of the four packages (`@activelayer/signals`, `@activelayer/core`, `@activelayer/next`, `@activelayer/express`), open the package on npmjs.com → Settings → Trusted Publisher → GitHub Actions and enter: organization or user `wayheming`, repository `activelayer-js`, workflow filename `release.yml`, environment `npm-publish`. The workflow then publishes with a short-lived OIDC token and no stored secret. Once it works, set each package's publishing access to "Require two-factor authentication and disallow tokens".
- **`NPM_TOKEN` (fallback).** Only if trusted publishing cannot be used: a granular npm access token with read and write access to the four packages, which can publish without an interactive second factor, stored as a secret of the `npm-publish` environment (Settings → Environments), not as a repository secret. Only the publish step sees it. Remove it once trusted publishing is configured.
- **The `npm-publish` environment.** Under Settings → Environments, create `npm-publish`, restrict its deployment branches to `main`, and optionally add required reviewers.
- **Repository settings.** Under Settings → Actions → General, allow GitHub Actions to create and approve pull requests, so the Version Packages pull request can be opened.

## License

[MIT](LICENSE) © Awesome Motive, Inc.
