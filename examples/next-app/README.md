# Next.js example

A Next.js App Router app with two forms protected by ActiveLayer:

- **`/contact`**: a contact form. The Server Action in [`app/contact/actions.ts`](app/contact/actions.ts) calls `checkSubmission()`.
- **`/signup`**: a sign-up form. The Server Action in [`app/signup/actions.ts`](app/signup/actions.ts) validates with Zod first and then checks with `safeParseNotSpam()`, as a `user_registration`.
- **`POST /api/contact`**: a Route Handler wrapped in `withActiveLayer()`, in [`app/api/contact/route.ts`](app/api/contact/route.ts).

The settings live in one file, [`lib/activelayer.ts`](lib/activelayer.ts). Both forms render `<ActiveLayerSignals />`.

## Run it

From the repository root:

```sh
pnpm install
pnpm build                                  # build the packages the example uses
cp examples/next-app/.env.example examples/next-app/.env.local
# put your API key into .env.local
pnpm --filter @activelayer-examples/next-app dev
```

Open http://localhost:3000. Without an API key the forms still work: every check fails open, and the reason is logged by the `onError` callback.

In your own project, install the package from npm instead: `npm install @activelayer/next`.
