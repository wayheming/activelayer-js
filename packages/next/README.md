# @activelayer/next

[ActiveLayer](https://activelayer.com) spam protection for Next.js forms. Submissions are checked on the server, inside your Server Action or Route Handler, and rejected when they are spam. No CAPTCHA.

- `checkSubmission(formData, { fields, type })` for Server Actions.
- `withActiveLayer(handler)` for Route Handlers.
- `notSpam()` for Zod schemas.
- `<ActiveLayerSignals />`, a client component that adds invisible bot signals to a form.

For the App Router. Built and tested against Next.js 16; Next.js 14 and 15 are supported. It only uses `fetch`, so it runs on both the Node.js and the Edge runtime.

## Install

```sh
npm install @activelayer/next
```

Create an API key in the [ActiveLayer dashboard](https://activelayer.com) and add it to your environment:

```sh
# .env.local
ACTIVELAYER_API_KEY=your-api-key
```

The key is a secret. Do not prefix it with `NEXT_PUBLIC_` and do not use it in client components.

## Server Actions

```tsx
// app/contact/page.tsx
import { ActiveLayerSignals } from '@activelayer/next/client';
import { send } from './actions';

export default function ContactPage() {
  return (
    <form action={send}>
      <input name="name" />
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
  const result = await checkSubmission(formData, {
    fields: { name: 'name', email: 'email', message: 'message' },
    type: 'form',
    formId: 'contact',
    expectSignals: true,
  });

  if (result.isSpam) {
    return { error: 'Your message could not be sent.' };
  }

  // Deliver the message.
}
```

`checkSubmission()` reads the mapped fields and the signal fields from the form data, and the visitor's IP address and user agent from `headers()`. It resolves with `{ isSpam, detectionId, executionTime, failedOpen, error? }`.

| Option                                       | Default                                                | Meaning                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `fields`                                     | `{ email: 'email', name: 'name', message: 'message' }` | Which form fields hold the email, name, message and (`websiteUrl`) a website. A list of names is joined. `false` skips a field. |
| `type`                                       | `'form'`                                               | `'form'`, `'comment'`, `'user_registration'` or `'review'`.                                                                     |
| `formId`, `formName`                         | none                                                   | Identify the form in the dashboard.                                                                                             |
| `expectSignals`                              | not set                                                | `true` once the form renders `<ActiveLayerSignals />`. See [Signals](#signals).                                                 |
| `trustedProxy`                               | `'auto'`                                               | What sits in front of your app. See [Client IP](#client-ip).                                                                    |
| `context`                                    | none                                                   | Extra scalar values to send along.                                                                                              |
| `apiKey`, `timeoutMs`, `failOpen`, `onError` | see `@activelayer/core`                                | Client settings.                                                                                                                |
| `ip`, `userAgent`, `headers`                 | read from `headers()`                                  | Override what is read from the request.                                                                                         |

Next.js 16 replaced `middleware.ts` with `proxy.ts`, and the Next.js docs advise doing security checks inside each Server Action and Route Handler. That is where this package works: call it in the action or handler that receives the form.

## Route Handlers

```ts
// app/api/contact/route.ts
import { withActiveLayer } from '@activelayer/next';

export const POST = withActiveLayer(
  async (request, context, check) => {
    const data = await request.formData(); // the body is still unread
    // Not spam: handle the submission.
    return Response.json({ ok: true });
  },
  { fields: { email: 'email', message: 'message' }, type: 'form' },
);
```

The wrapper checks `POST`, `PUT` and `PATCH` requests with a form (`application/x-www-form-urlencoded`, `multipart/form-data`) or JSON body. Spam is answered with `422` and `{ "error": "spam_detected" }` and your handler does not run. Other requests go straight to the handler, with `check` set to `null`.

- The wrapper reads a copy of the body. For routes that receive large file uploads, call `checkSubmission(formData, { headers: request.headers, ... })` inside the handler instead, after you have read the form yourself.
- `onSpam: (request, result) => Response` builds the spam response yourself.
- `block: false` always calls the handler; decide there with `check.isSpam`.

For forms sent as JSON, include the signals in the body:

```ts
import { collectSignals } from '@activelayer/signals';

body: JSON.stringify({ email, message, ...(await collectSignals(form)) });
```

## Zod

`notSpam()` is a refinement for `.superRefine()`. The check runs after your own validation and only when the fields are valid.

```ts
'use server';

import { notSpam } from '@activelayer/next';
import { z } from 'zod';

const fields = z.object({
  email: z.string().email(),
  message: z.string().min(1),
});

export async function send(formData: FormData) {
  const schema = fields.superRefine(notSpam({ type: 'form', formData }));
  const parsed = await schema.safeParseAsync(Object.fromEntries(formData));

  if (!parsed.success) {
    return { errors: parsed.error.issues.map((issue) => issue.message) };
  }
  // Valid and not spam.
}
```

Two things to know:

- The check is asynchronous: use `safeParseAsync()` or `parseAsync()`.
- Pass the raw `formData`. Zod drops fields that are not in the schema, and the signal fields are not.

Options: everything `checkSubmission()` takes, plus `message` and `path` for the issue, and `onResult(result)` to get the `detectionId`. Works with Zod 3 and Zod 4.

## Signals

`<ActiveLayerSignals />` renders three off-screen fields inside your form and fills them in: a honeypot, behavioral signals (timings and counts, never what was typed) and environment signals. They make detection considerably better, and visitors never see them.

```tsx
import { ActiveLayerSignals } from '@activelayer/next/client';

<form action={send}>
  {/* your fields */}
  <ActiveLayerSignals />
</form>;
```

- It is a client component. You can render it from a server component.
- Put it inside the `<form>`. Each signal can be switched off: `<ActiveLayerSignals behavioral={false} />`.
- The fields are part of the server-rendered HTML, so a post made without running the page's scripts is recognisable.

Once the component is on a form, set **`expectSignals: true`** in that form's check. A submission that arrives without the fields (a bot posting straight to your action) is then reported to the API as such. Leave it unset for forms without the component. If you switched signals off, list the ones you render: `expectSignals: ['honeypot', 'environment']`.

## Client IP

**A wrong client IP is the most likely cause of false positives.** If ActiveLayer sees the address of your proxy or load balancer instead of the visitor's, every visitor appears to come from the same machine. Tell the SDK what sits in front of your app:

| `trustedProxy`                | Use it when                                                                                                                                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'vercel'`                    | The app runs on Vercel.                                                                                                                                                                                                 |
| `'cloudflare'`                | Every request reaches the app through Cloudflare (`cf-connecting-ip`).                                                                                                                                                  |
| `1`, `2`, …                   | That many reverse proxies you control sit in front (`x-forwarded-for`, counted from the right).                                                                                                                         |
| `{ header: 'fly-client-ip' }` | Your platform puts the address in a header of its own.                                                                                                                                                                  |
| `'none'`                      | No proxy. Next.js does not expose the socket address, so no IP is sent.                                                                                                                                                 |
| `'auto'`                      | Default: Vercel headers on Vercel, `cf-connecting-ip` when Cloudflare's `cf-ray` is present, else the first `x-forwarded-for` entry. Convenient, but it trusts headers a client can forge when nothing overwrites them. |

Set it once, explicitly, for production:

```ts
// lib/activelayer.ts
import { createActiveLayer } from '@activelayer/next';

export const activelayer = createActiveLayer({
  trustedProxy: 'vercel',
  onError: (error) => console.warn(`[activelayer] ${error.code}: ${error.message}`),
});

// then: activelayer.checkSubmission(...), activelayer.withActiveLayer(...), activelayer.notSpam(...)
```

Cloudflare in front of Vercel: use `'cloudflare'`. More detail is in the [`@activelayer/core` README](../core/README.md#client-ip).

## Fail open

If ActiveLayer does not answer within 2 seconds, or answers with an error, the check resolves with `isSpam: false` and `failedOpen: true`, and your form keeps working. Pass `onError` to log those cases. Set `failOpen: false` to have `checkSubmission()` throw instead.

A missing `ACTIVELAYER_API_KEY` also fails open, with `error.code === 'missing_api_key'`. Log `onError` in production so you notice.

## Feedback

```ts
import { createClient } from '@activelayer/next';

await createClient().feedback({ detectionId, isSpam: false }); // that one was legitimate
```

## Example

A complete app with a contact form, a sign-up form and a Route Handler is in [`examples/next-app`](../../examples/next-app).

## License

MIT © Awesome Motive, Inc.
