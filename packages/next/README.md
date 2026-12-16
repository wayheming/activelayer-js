# @activelayer/next

[ActiveLayer](https://activelayer.com) spam protection for Next.js forms. Submissions are checked on the server, inside your Server Action or Route Handler, and rejected when they are spam. No CAPTCHA.

- `checkSubmission(formData, { fields, type })` for Server Actions.
- `withActiveLayer(handler)` for Route Handlers.
- `safeParseNotSpam()` and `notSpam()` for Zod schemas.
- `<ActiveLayerSignals />`, a client component that adds invisible bot signals to a form.

For the App Router. Built and tested against Next.js 16; Next.js 15 is supported. On Next.js 14 the check in a Server Action works, but **the `<ActiveLayerSignals />` component is not supported on Next.js 14 yet** ([#8](https://github.com/wayheming/activelayer-js/issues/8)). It only uses `fetch`, so it runs on both the Node.js and the Edge runtime.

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

The check goes in the Server Action that receives the form. How the action tells the form about a rejected submission depends on your React version.

### React 19 (Next.js 15 and later): `useActionState`

The action returns a state and the form renders it. [`useActionState`](https://react.dev/reference/react/useActionState) is new in React 19; it does not exist in the React 18 that Next.js 14 uses.

```ts
// app/contact/actions.ts
'use server';

import { checkSubmission } from '@activelayer/next';

export type ContactState = {
  status: 'idle' | 'sent' | 'error';
  error?: string;
  // What was submitted, so that a rejected form is not handed back empty.
  values?: { name: string; email: string; message: string };
};

export async function send(_previous: ContactState, formData: FormData): Promise<ContactState> {
  const result = await checkSubmission(formData, {
    fields: { name: 'name', email: 'email', message: 'message' },
    type: 'form',
    formId: 'contact',
    expectSignals: true,
  });

  if (result.isSpam) {
    const text = (field: string) => String(formData.get(field) ?? '');
    return {
      status: 'error',
      error: 'Your message could not be sent.',
      values: { name: text('name'), email: text('email'), message: text('message') },
    };
  }

  // Deliver the message.
  return { status: 'sent' };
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
  const [state, action, pending] = useActionState(send, { status: 'idle' });

  if (state.status === 'sent') {
    return <p role="status">Thank you. Your message has been sent.</p>;
  }

  return (
    <form action={action}>
      <input name="name" defaultValue={state.values?.name} />
      <input name="email" type="email" required defaultValue={state.values?.email} />
      <textarea name="message" required defaultValue={state.values?.message} />
      <ActiveLayerSignals />
      {state.status === 'error' ? <p role="alert">{state.error}</p> : null}
      <button type="submit" disabled={pending}>
        Send
      </button>
    </form>
  );
}
```

Render `<ContactForm />` from `app/contact/page.tsx`. React resets a form when its action finishes, so the action returns the submitted `values` and the fields take them as `defaultValue`: a visitor whose message was rejected does not have to type it again.

### Next.js 14 and React 18: a direct action and a redirect

**`<ActiveLayerSignals />` is not supported on Next.js 14 yet**: there the import comes back `undefined` and the page fails with a `500` ([#8](https://github.com/wayheming/activelayer-js/issues/8)). So this example leaves the component out and does not set `expectSignals`; submissions are checked on their content, IP address and user agent. On Next.js 15 and later the same example works, and you can add the component and `expectSignals: true` as in the React 19 example.

An action that is bound straight to `<form action={send}>` has to return nothing, so it ends in a [`redirect()`](https://nextjs.org/docs/app/api-reference/functions/redirect) for both outcomes, and the page shows the error from the query string.

```ts
// app/contact/actions.ts
'use server';

import { checkSubmission } from '@activelayer/next';
import { redirect } from 'next/navigation';

export async function send(formData: FormData): Promise<void> {
  const result = await checkSubmission(formData, {
    fields: { name: 'name', email: 'email', message: 'message' },
    type: 'form',
    formId: 'contact',
  });

  if (result.isSpam) {
    redirect('/contact?error=1');
  }

  // Deliver the message.
  redirect('/contact/thanks');
}
```

```tsx
// app/contact/page.tsx
import { send } from './actions';

type Props = {
  // A plain object in Next.js 14, a Promise since Next.js 15. `await` reads both.
  searchParams: { error?: string } | Promise<{ error?: string }>;
};

export default async function ContactPage({ searchParams }: Props) {
  const { error } = await searchParams;

  return (
    <form action={send}>
      {error ? <p role="alert">Your message could not be sent.</p> : null}
      <input name="name" />
      <input name="email" type="email" required />
      <textarea name="message" required />
      <button type="submit">Send</button>
    </form>
  );
}
```

Add an `app/contact/thanks/page.tsx` for the other outcome. The redirect loads the page again, so the fields come back empty. To keep what was typed on React 18, use `useFormState` from `react-dom` in a client component: it takes the same action as `useActionState` above and returns `[state, action]`.

### Options

`checkSubmission()` reads the mapped fields and the signal fields from the form data, and the visitor's IP address and user agent from `headers()`. It resolves with `{ isSpam, detectionId, executionTime, failedOpen, error? }`.

| Option                                       | Default                                                | Meaning                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `fields`                                     | `{ email: 'email', name: 'name', message: 'message' }` | Which form fields hold the email, name, message and (`websiteUrl`) a website. A list of names is joined. `false` skips a field. |
| `type`                                       | `'form'`                                               | `'form'`, `'comment'`, `'user_registration'` or `'review'`.                                                                     |
| `formId`, `formName`                         | none                                                   | Identify the form in the dashboard.                                                                                             |
| `expectSignals`                              | not set                                                | `true` once the form renders `<ActiveLayerSignals />`. See [Signals](#signals).                                                 |
| `trustedProxy`                               | `'auto'`                                               | What sits in front of your app. Needed when you host the app yourself. See [Client IP](#client-ip).                             |
| `context`                                    | none                                                   | Extra scalar values to send along.                                                                                              |
| `apiKey`, `timeoutMs`, `failOpen`, `onError` | see `@activelayer/core`                                | Client settings. `timeoutMs` and `failOpen` can be set per call, also on helpers from `createActiveLayer()`.                    |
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
- A request that repeats a checked field (`message=a&message=b`), or sends a list for one in JSON, is answered with the same `422` without asking the API. `FormData.get()` and `Object.fromEntries()` disagree on which value of a repeated field they return, so this guarantees that what your handler reads is what was checked. `check.error.code` is `'invalid_field'` in that case. `checkSubmission()` does the same in Server Actions.

For forms sent as JSON, include the signals in the body. `collectSignals()` comes from `@activelayer/signals`, which your app has to depend on itself to import it:

```sh
npm install @activelayer/signals
```

```ts
import { collectSignals } from '@activelayer/signals';

async function submit(form: HTMLFormElement) {
  const { email, message } = Object.fromEntries(new FormData(form));

  return fetch('/api/contact', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, message, ...(await collectSignals(form)) }),
  });
}
```

## Zod

Validate first, then check, so that invalid input never costs a check. There are two ways.

### `safeParseNotSpam()`: any Zod version

```ts
'use server';

import { safeParseNotSpam } from '@activelayer/next';
import { z } from 'zod';

const schema = z.object({
  email: z.string().email(),
  message: z.string().min(1),
});

export async function send(formData: FormData) {
  const parsed = await safeParseNotSpam(schema, Object.fromEntries(formData), {
    type: 'form',
    formData,
  });

  if (!parsed.success) {
    return parsed.spam
      ? { error: parsed.message }
      : { errors: parsed.error.issues.map((issue) => issue.message) };
  }
  // parsed.data is valid and not spam. parsed.result.detectionId identifies the check.
}
```

It runs `schema.safeParseAsync()` and sends only data that parsed.

`Object.fromEntries(formData)` keeps one value per field, the last one, so the parsed data cannot show that a field was posted twice. The raw `formData` you pass in the options can: if it holds a checked field (`email`, `name`, `message`, or whatever `fields` maps) more than once, the submission is rejected without asking the API, the same as in `withActiveLayer()`. It comes back as spam with `parsed.result.error.code === 'invalid_field'`. `notSpam()` applies the same rule. Without `formData` in the options there is nothing to compare against, so always pass it.

The result is one of:

| `success` | `spam`  | Also set                                | Meaning                     |
| --------- | ------- | --------------------------------------- | --------------------------- |
| `true`    | `false` | `data`, `result`                        | Valid and not spam.         |
| `false`   | `false` | `error` (your schema's), `result: null` | Invalid. No check was made. |
| `false`   | `true`  | `message`, `result`                     | Valid, and spam.            |

### `notSpam()`: a refinement, for Zod 4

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
  // parsed.data is valid and not spam.
}
```

Spam becomes a form-level issue (`message` and `path` are options). With Zod 4 the refinement sees the issues found so far and skips the check when a field is invalid.

**Zod 3:** use `safeParseNotSpam()`. Zod 3 runs a refinement even when a field failed a check such as `.email()` or `.min()`, and gives it no way to tell, so `notSpam()` would spend a check on input that is rejected anyway.

For both:

- The check is asynchronous: `notSpam()` needs `safeParseAsync()` or `parseAsync()`.
- Pass the raw `formData`. Zod drops fields that are not in the schema, and the signal fields are not. It is also what a repeated field is detected in.
- Options: everything `checkSubmission()` takes, plus `message` for the spam message and `onResult(result)` to get the `detectionId`.

## Signals

Not supported on Next.js 14 yet ([#8](https://github.com/wayheming/activelayer-js/issues/8)): use it on Next.js 15 and later.

`<ActiveLayerSignals />` renders three off-screen fields inside your form and fills them in: a honeypot, behavioral signals (timings and counts, never what was typed) and environment signals. They make detection considerably better, and visitors never see them.

<!-- snippet-check: skip (a fragment of a component) -->

```tsx
import { ActiveLayerSignals } from '@activelayer/next/client';

<form action={action}>
  {/* your fields */}
  <ActiveLayerSignals />
</form>;
```

- It is a client component. You can render it from a server component.
- Put it inside the `<form>`. Each signal can be switched off: `<ActiveLayerSignals behavioral={false} />`.
- The fields are part of the server-rendered HTML, so a post made without running the page's scripts is recognisable.

### Content Security Policy

The fields are kept off screen by a CSS class and, as a fallback, by an inline style. A policy whose `style-src` has no `'unsafe-inline'` blocks inline styles, so the fields would show up until the component hydrates. With such a policy, import the stylesheet once and switch the inline style off:

```tsx
// app/layout.tsx
import '@activelayer/next/styles.css';
```

<!-- snippet-check: skip (a fragment of a component) -->

```tsx
<ActiveLayerSignals inlineStyle={false} />
```

The stylesheet is one rule for `.activelayer-offscreen` and the three wrapper classes. Do not replace it with `display: none`.

Once the component is on a form, set **`expectSignals: true`** in that form's check. A submission that arrives without the fields (a bot posting straight to your action) is then reported to the API as such. Leave it unset for forms without the component. If you switched signals off, list the ones you render: `expectSignals: ['honeypot', 'environment']`.

## Client IP

The visitor's IP address is part of every check. It has to be the visitor's, and it has to come from a source the visitor cannot write. Anyone can send an `X-Forwarded-For` header, so **no forwarding header is believed unless you say what sits in front of your app.**

| Where the app runs                                                       | What to set                                                                                                                                        |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel                                                                   | Nothing, unless system environment variables are disabled (see below). The default (`'auto'`) uses the headers Vercel overwrites on every request. |
| Your own server behind one reverse proxy (nginx, Caddy, a load balancer) | `trustedProxy: 1`, or the number of proxies, **only if** the three conditions below hold.                                                          |
| A platform that sets a header of its own                                 | `trustedProxy: { header: 'fly-client-ip' }`                                                                                                        |
| Behind Cloudflare, with authenticated ingress                            | `trustedProxy: 'cloudflare'`. See below.                                                                                                           |
| Directly on the internet, no proxy                                       | `trustedProxy: 'none'`                                                                                                                             |

```ts
// lib/activelayer.ts
import { createActiveLayer } from '@activelayer/next';

export const activelayer = createActiveLayer({
  trustedProxy: 1, // exactly one reverse proxy of your own in front; leave it out on Vercel
  onError: (error) => console.warn(`[activelayer] ${error.code}: ${error.message}`),
});

// then: activelayer.checkSubmission(...), activelayer.withActiveLayer(...),
// activelayer.safeParseNotSpam(...), activelayer.notSpam(...)
```

**Vercel with system environment variables disabled.** `'auto'` recognises Vercel by its [`VERCEL` system environment variable](https://vercel.com/docs/environment-variables/system-environment-variables#vercel). If the project has system environment variables disabled ("Automatically expose System Environment Variables" is off in the project settings), `'auto'` cannot tell that it runs on Vercel and sends no visitor IP: enable them, or set `trustedProxy: 'vercel'`.

**Self-hosting: set `trustedProxy`.** Next.js does not expose the address of the connection to Server Actions and Route Handlers, and outside Vercel the default trusts no header. Without `trustedProxy` (or an `ip` you pass yourself) the check is sent without an IP address, and the API then judges it by the address it came from: your server, the same for every visitor. The package logs a warning once when that happens. `trustedProxy: 'none'` says it is intended and silences the warning.

**A number: only when all three of these are true.** `trustedProxy: n` reads `x-forwarded-for` and takes the entry `n` places from the right end, the one written by the outermost of your proxies. That entry is the visitor's address only if:

1. **Exactly `n` reverse proxies sit between the internet and the app, and you control every one of them** (nginx, Caddy, a load balancer, an ingress controller). Count them all: a CDN in front of a load balancer in front of nginx is `3`.
2. **Each of them appends the address it received the connection from to `x-forwarded-for`**, or, for the outermost one, overwrites the header with it. That is `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` in nginx, and the default in Caddy and most load balancers. A proxy that passes the header through unchanged, or does not set it, breaks the count.
3. **The app cannot be reached around them.** It listens on a private address or a port that only the proxy can connect to. If a visitor can connect to the app directly, they write the whole header themselves.

When one of them does not hold, the address is wrong in a way that no error shows. With `n` too high, or with a way around the proxies, the entry that is read is one the visitor sent, so they can pass off any address as their own. With `n` too low, it is the address of one of your proxies, the same for every visitor. If you cannot vouch for all three, do not use a number: use `{ header }` when your platform overwrites a header of its own, or pass the address yourself as `ip`. To verify the setting, send a request with a made-up header through the front door (`curl -H 'X-Forwarded-For: 203.0.113.99' https://your-site.example/...`) and check that the detection in the dashboard shows your real address, not `203.0.113.99`.

**Cloudflare.** `'cloudflare'` reads `cf-connecting-ip`, and is never chosen automatically. Use it only when requests can reach the app through your Cloudflare zone and no other way: a Cloudflare Tunnel with no public access to the origin, or Authenticated Origin Pulls with a certificate of your zone or hostname. Allowing Cloudflare's IP ranges is not enough, because they are shared by all Cloudflare customers ([Cloudflare docs](https://developers.cloudflare.com/fundamentals/reference/http-headers/#trust-visitor-ip-headers)). With Cloudflare in front of Vercel, the same condition applies to the deployment's own URL; if it is reachable directly, leave the default, which uses the address Vercel saw.

More detail is in the [`@activelayer/core` README](../core/README.md#client-ip).

## Fail open

If ActiveLayer does not answer within 2 seconds, or answers with an error, the check resolves with `isSpam: false` and `failedOpen: true`, and your form keeps working. Pass `onError` to log those cases; whatever the callback throws or rejects with is ignored. Set `failOpen: false` to have `checkSubmission()` throw instead.

`failOpen` and `timeoutMs` can be set per call, and they apply to that call even when the client is shared: `activelayer.checkSubmission(formData, { failOpen: false, timeoutMs: 5000 })` throws on a `503` although the client from `createActiveLayer()` fails open. The same goes for `withActiveLayer()`, `notSpam()` and `safeParseNotSpam()`. A wrapped Route Handler that fails closed rejects, which Next.js answers with a `500`.

A missing `ACTIVELAYER_API_KEY` also fails open, with `error.code === 'missing_api_key'`. Log `onError` in production so you notice.

## Feedback

```ts
import { createClient } from '@activelayer/next';

export async function reportLegitimate(detectionId: string) {
  await createClient().feedback({ detectionId, isSpam: false }); // that one was legitimate
}
```

## Example

A complete app with a contact form, a sign-up form and a Route Handler is in [`examples/next-app`](../../examples/next-app).

## License

MIT © Awesome Motive, Inc.
