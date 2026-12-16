# @activelayer/core

Typed client for the [ActiveLayer](https://activelayer.com) spam detection API. Check a form submission on your server and reject it when it is spam. No CAPTCHA.

- Uses `fetch` only: runs on Node.js 18+, Edge runtimes (Vercel, Cloudflare Workers), Bun and Deno.
- ESM and CommonJS builds, with TypeScript types.
- Answers within 2 seconds or gets out of the way: it **fails open** by default.

Using Next.js or Express? Start with [`@activelayer/next`](../next) or [`@activelayer/express`](../express); they wrap this package.

## Install

```sh
npm install @activelayer/core
```

Create an API key in the [ActiveLayer dashboard](https://activelayer.com) and put it in the `ACTIVELAYER_API_KEY` environment variable. The key is a secret: it belongs on the server and must never reach the browser. The client refuses to start in a browser.

## Check a submission

```ts
import { createClient } from '@activelayer/core';

const activelayer = createClient(); // reads ACTIVELAYER_API_KEY

const result = await activelayer.check({
  type: 'form', // 'form' | 'comment' | 'user_registration' | 'review'
  email: 'jane@example.com',
  name: 'Jane Doe',
  message: 'Hello, I would like a quote.',
  ip: clientIp, // the visitor's IP: see "Client IP" below
  userAgent: request.headers.get('user-agent'),
  context: { formId: 'contact' },
});

if (result.isSpam) {
  // Reject the submission.
}
```

`check()` resolves with:

| Field           | Type               | Meaning                                                                    |
| --------------- | ------------------ | -------------------------------------------------------------------------- |
| `isSpam`        | `boolean`          | `true` when the submission should be rejected.                             |
| `detectionId`   | `string \| null`   | Identifier of this check. Store it if you want to send feedback later.     |
| `executionTime` | `number \| null`   | Time the API spent, as reported by the API.                                |
| `failedOpen`    | `boolean`          | `true` when the API could not be asked and the submission was let through. |
| `error`         | `ActiveLayerError` | Present when `failedOpen` is `true`.                                       |

Comments (`type: 'comment'`, or `activelayer.checkComment(...)`) are sent to the comment endpoint; every other type goes to the general one.

### Check a whole form, with signals

`checkSubmission()` takes the submitted form as it arrives (`FormData`, `URLSearchParams` or a parsed body object), reads the fields you map, and picks up the signal fields posted by [`@activelayer/signals`](../signals):

```ts
const result = await activelayer.checkSubmission(formData, {
  fields: { email: 'email', name: ['first_name', 'last_name'], message: 'message' },
  type: 'form',
  ip: clientIp,
  userAgent,
  formId: 'contact',
});
```

`fields` defaults to `{ email: 'email', name: 'name', message: 'message' }`. A list of fields is joined into one value. Use a dot path (`'user.email'`) for nested JSON bodies.

## Fail open

A spam filter that is down must not take your forms down with it. By default, when the API cannot be reached, does not answer within the timeout, or answers with an error, `check()` resolves with `isSpam: false` and `failedOpen: true`, and the submission goes through.

```ts
const activelayer = createClient({
  timeoutMs: 2000, // default
  failOpen: true, // default
  onError: (error) => logger.warn({ code: error.code, status: error.status }, error.message),
});
```

Use `onError` to see what is going wrong: it is called for every failure, including the ones that fail open. `error.code` is one of `missing_api_key`, `timeout`, `network`, `http` (see `error.status`), `invalid_response`, `invalid_request`.

To block submissions instead when the API is unavailable, set `failOpen: false`. `check()` then throws an `ActiveLayerError`, which you handle yourself. You can also choose per call: `activelayer.check(input, { failOpen: false, timeoutMs: 5000 })`.

## Client IP

The visitor's IP address is one of the things a check looks at. **Sending the wrong address, typically the address of your own proxy or load balancer, is the most likely cause of false positives**, because then every visitor appears to come from the same machine.

Which request header holds the real address depends on what sits in front of your app. `resolveClientIp()` reads it for you; tell it your setup with `trustedProxy`:

```ts
import { resolveClientIp } from '@activelayer/core';

const ip = resolveClientIp(request.headers, { trustedProxy: 'cloudflare' });
```

| `trustedProxy` | Use it when                                                            | Address is read from                                               |
| -------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `'vercel'`     | The app runs on Vercel.                                                | `x-vercel-forwarded-for`, then `x-real-ip`, then `x-forwarded-for` |
| `'cloudflare'` | Every request reaches the app through Cloudflare.                      | `cf-connecting-ip` only                                            |
| a number `n`   | `n` reverse proxies you control sit in front (nginx, a load balancer). | `x-forwarded-for`, `n` entries from the right                      |
| `{ header }`   | Your proxy writes the client address into a header of its own.         | That header, for example `{ header: 'fly-client-ip' }`             |
| `'none'`       | The app is reached directly, with no proxy.                            | `remoteAddress` only; headers are ignored                          |
| `'auto'`       | Default. You have not said.                                            | Best effort, see below                                             |

`'auto'` uses the Vercel headers when it runs on Vercel, `cf-connecting-ip` when the request carries Cloudflare's `cf-ray` header, and otherwise the first address in `x-forwarded-for`, then `x-real-ip`, then `remoteAddress`. It is convenient, but it believes headers that a client can forge when nothing in front of your app overwrites them. **Set `trustedProxy` explicitly in production.**

Notes:

- Pass `remoteAddress` (for example `req.socket.remoteAddress`) when your platform has it; it is the fallback in every mode.
- Cloudflare in front of Vercel: use `'cloudflare'`, and make sure the app cannot be reached around Cloudflare.
- `resolveClientIp()` returns `null` when it finds no address. Leave `ip` out in that case. Do not substitute your server's own address.
- Ports, IPv6 brackets and IPv4-mapped IPv6 (`::ffff:203.0.113.7`) are cleaned up; anything that is not an IP address is ignored.

## Feedback

When a verdict turns out to be wrong, say so. It improves the results for your project.

```ts
await activelayer.feedback({ detectionId: result.detectionId, isSpam: false }); // it was legitimate
```

## Verify the key

```ts
const { valid } = await activelayer.verify();
```

## Options

| Option      | Default                                                                      | Meaning                                                |
| ----------- | ---------------------------------------------------------------------------- | ------------------------------------------------------ |
| `apiKey`    | `process.env.ACTIVELAYER_API_KEY`                                            | Your project's API key.                                |
| `baseUrl`   | `process.env.ACTIVELAYER_API_URL`, then `https://api.activelayer.com/api/v1` | API base URL.                                          |
| `timeoutMs` | `2000`                                                                       | How long to wait for the API.                          |
| `failOpen`  | `true`                                                                       | Let submissions through when the API cannot be asked.  |
| `onError`   | none                                                                         | Called with every `ActiveLayerError`.                  |
| `fetch`     | global `fetch`                                                               | A `fetch` implementation, for tests or older runtimes. |
| `userAgent` | none                                                                         | Appended to the `User-Agent` of API requests.          |

## Request limits

The API limits the size of what it accepts. The client applies the limits for you, so an unusually long submission is checked instead of rejected:

| Value                        | Limit                                                               | What the client does                                         |
| ---------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------ |
| `message`                    | 20,000 characters                                                   | Shortens it.                                                 |
| `email`, `name`, `userAgent` | 255 characters each                                                 | Shortens them.                                               |
| `websiteUrl`                 | 500 characters, a valid URL                                         | Adds `https://` to a bare domain; drops it if still invalid. |
| `ip`                         | a valid IPv4 or IPv6 address                                        | Drops it if invalid.                                         |
| `context`                    | 50 keys                                                             | Keeps the first 50; signals always fit.                      |
| `context` values             | 255 to 2,000 characters depending on the key, 500 for your own keys | Shortens them. Only strings, numbers and booleans are sent.  |

`context` accepts `formId`, `formName`, `siteUrl`, and for comments `postId`, `postTitle`, `postUrl`, `postType`, `commentType`, plus scalar keys of your own.

## Signals

`parseSignals(source, { expect })` turns the posted signal fields into the `context` entries the API expects; `check()` and `checkSubmission()` call it for you when you pass `signals` (or the form). Everything from the browser is validated: malformed, oversized or stale values are dropped.

`expectSignals` tells the client which fields your form renders:

| `expectSignals`   | Meaning                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| not set (default) | Use the fields that were posted. A field that is absent is taken to be switched off.             |
| `true`            | The form renders all three fields. A submission without them is reported to the API as stripped. |
| `['honeypot', …]` | The form renders exactly these fields.                                                           |
| `false`           | Ignore the signal fields.                                                                        |

Once the signal fields are on your form, set `expectSignals: true`: bots that post straight to your endpoint without loading the page then stand out.

## License

MIT © Awesome Motive, Inc.
