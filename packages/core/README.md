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

Use `onError` to see what is going wrong: it is called for every failure, including the ones that fail open. `error.code` is one of `missing_api_key`, `timeout`, `network`, `http` (see `error.status`), `invalid_response`, `invalid_request`, `invalid_field` (see [Repeated fields](#repeated-fields)). The callback cannot break a check: whatever it throws, and the rejection of an `async` callback, is ignored.

The timeout covers the whole exchange, from connecting to reading the last byte of the response.

To block submissions instead when the API is unavailable, set `failOpen: false`. `check()` then throws an `ActiveLayerError`, which you handle yourself. You can also choose per call: `activelayer.check(input, { failOpen: false, timeoutMs: 5000 })`.

## Client IP

The visitor's IP address is one of the things a check looks at. Two mistakes are possible, and both hurt:

- **Sending the address of your own proxy or load balancer.** Every visitor then appears to come from the same machine, which is the most likely cause of false positives.
- **Believing a header the visitor wrote.** Anyone can send `X-Forwarded-For: 1.2.3.4`. A header only says something about the visitor when a proxy you trust wrote it.

So `resolveClientIp()` trusts no forwarding header unless you tell it what sits in front of your app:

```ts
import { resolveClientIp } from '@activelayer/core';

// Default: the address of the connection, or what Vercel reports on Vercel.
const ip = resolveClientIp(req.headers, { remoteAddress: req.socket.remoteAddress });

// One reverse proxy of your own in front of the app.
const ip = resolveClientIp(req.headers, {
  trustedProxy: 1,
  remoteAddress: req.socket.remoteAddress,
});
```

| `trustedProxy` | Use it when                                                                                                       | Address is read from                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `'auto'`       | Default.                                                                                                          | On Vercel: the Vercel headers. Anywhere else: `remoteAddress` only, no header |
| `'vercel'`     | The app runs on Vercel.                                                                                           | `x-vercel-forwarded-for`, then `x-real-ip`, then `x-forwarded-for`            |
| `'cloudflare'` | Requests can reach the app through your Cloudflare zone and no other way.                                         | `cf-connecting-ip` only                                                       |
| a number `n`   | `n` reverse proxies you control sit in front (nginx, a load balancer), and the app cannot be reached around them. | `x-forwarded-for`, `n` entries from the right                                 |
| `{ header }`   | Your proxy overwrites a header of its own with the client address.                                                | That header, for example `{ header: 'fly-client-ip' }`                        |
| `'none'`       | The app is reached directly, with no proxy.                                                                       | `remoteAddress` only                                                          |

Every mode falls back to `remoteAddress` when its header is missing.

**A number.** `n` is only right when all of this is true: exactly `n` reverse proxies sit in front of the app and you control each of them; each appends the address it received the connection from to `x-forwarded-for` (the outermost may overwrite the header instead); and the app cannot be reached around them. With `n` too high, or with a way around the proxies, the entry that is read is one the visitor sent. With `n` too low, it is the address of one of your proxies, the same for every visitor. Neither case raises an error.

**Vercel.** Vercel overwrites `x-forwarded-for`, `x-real-ip` and `x-vercel-forwarded-for` on every request and does not forward values a client sent, so they can be believed ([Vercel docs](https://vercel.com/docs/headers/request-headers)). `'auto'` recognises Vercel by its [`VERCEL` system environment variable](https://vercel.com/docs/environment-variables/system-environment-variables#vercel). If the project has system environment variables disabled ("Automatically expose System Environment Variables" is off in the project settings), `'auto'` cannot tell that it runs on Vercel and sends no visitor IP: enable them, or set `trustedProxy: 'vercel'`.

**Cloudflare.** `'cloudflare'` is never chosen for you, and a request that merely carries `cf-ray` or `cf-connecting-ip` is not believed. Use it only when the connection from Cloudflare to your origin is authenticated for your zone: a Cloudflare Tunnel with no public access to the origin, or Authenticated Origin Pulls with a certificate of your zone or hostname. Allowing Cloudflare's IP ranges is not enough, because those ranges are shared by every Cloudflare customer; without authenticated ingress, anyone who finds your origin can send `cf-connecting-ip` themselves ([Cloudflare docs](https://developers.cloudflare.com/fundamentals/reference/http-headers/#trust-visitor-ip-headers)). The same goes for Cloudflare in front of Vercel: the deployment must not be reachable on its own URL.

**When no address is known.** `resolveClientIp()` returns `null`. Leave `ip` out of the check in that case, and never substitute a guess. Be aware of what happens next: a check without an `ip` is judged by the address it came from, which is your server, the same one for every visitor. That costs accuracy, so it is worth configuring `trustedProxy` (or passing `remoteAddress`) rather than leaving it at that.

Ports, IPv6 brackets and IPv4-mapped IPv6 (`::ffff:203.0.113.7`) are cleaned up; anything that is not an IP address is ignored.

## Repeated fields

A form post can carry the same field twice (`message=hello&message=spam`). Frameworks disagree on what that means: `FormData.get()` returns the first value, `Object.fromEntries(formData)` keeps the last, and `express.urlencoded()` builds a list. A check that looked at one value while your code used another would be worthless.

`checkSubmission()` therefore refuses a submission in which a field it reads (the mapped fields and the signal fields) appears more than once, or is a list or an object instead of a single value. The API is not asked. The result is:

```ts
{ isSpam: true, failedOpen: false, detectionId: null, error } // error.code === 'invalid_field'
```

This is not an outage, so it does not fail open, whatever `failOpen` says. Fields you do not check (a group of checkboxes, say) may repeat freely. `readField()` returns the list of all values for a repeated field, and `extractFields()` throws the same `invalid_field` error.

## Text limits

Values longer than the API accepts are shortened. The cut never splits a character: an emoji or other character that straddles the limit is dropped as a whole, and stray surrogates are replaced, so the request body is always valid Unicode. `truncate(text, max)` is exported if you need the same for your own fields.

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
