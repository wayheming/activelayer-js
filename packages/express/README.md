# @activelayer/express

[ActiveLayer](https://activelayer.com) spam protection middleware for Express. It checks a submitted form before your route runs and rejects it when it is spam. No CAPTCHA.

Works with Express 4 and 5, and with Fastify through `@fastify/express`.

## Install

```sh
npm install @activelayer/express
```

Create an API key in the [ActiveLayer dashboard](https://activelayer.com) and set it as the `ACTIVELAYER_API_KEY` environment variable. Keep it on the server.

## Use

```js
import express from 'express';
import { protect } from '@activelayer/express';

const app = express();

app.post(
  '/contact',
  express.urlencoded({ extended: false }), // protect() needs a parsed body
  protect({
    fields: { name: 'name', email: 'email', message: 'message' },
    type: 'form',
  }),
  (req, res) => {
    // Not spam. The result of the check is on req.activelayer.
    res.send('Thank you!');
  },
);
```

`protect()` reads the mapped fields from `req.body`, checks them, and:

- **spam:** answers `422` with `{ "error": "spam_detected" }`; your route does not run;
- **not spam:** sets `req.activelayer = { isSpam, detectionId, executionTime, failedOpen }` and calls `next()`.

It checks `POST`, `PUT` and `PATCH` requests and ignores the rest. Put it **after** the body parser (`express.urlencoded()` or `express.json()`). For `multipart/form-data`, put it after your multipart parser (for example `multer().none()`). If `req.body` is empty, the middleware lets the request through and reports it once, so a missing body parser does not go unnoticed.

A request that repeats a checked field (`message=a&message=b`, which `express.urlencoded()` turns into a list) is answered like spam, without asking the API: the check cannot know which of the values your route would use. `req.activelayer.error.code` is `'invalid_field'` in that case.

## Options

| Option                                                 | Default                                                | Meaning                                                                                                                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fields`                                               | `{ email: 'email', name: 'name', message: 'message' }` | Which body fields hold the email, name, message and (`websiteUrl`) a website. A list of names is joined; a dot path (`'user.email'`) reads nested JSON; `false` skips a field. |
| `type`                                                 | `'form'`                                               | `'form'`, `'comment'`, `'user_registration'` or `'review'`.                                                                                                                    |
| `formId`, `formName`                                   | none                                                   | Identify the form in the dashboard.                                                                                                                                            |
| `expectSignals`                                        | not set                                                | `true` once the form posts the signal fields. See [Signals](#signals).                                                                                                         |
| `trustedProxy`                                         | not set: uses `req.ip`                                 | What sits in front of your app. See [Client IP](#client-ip).                                                                                                                   |
| `block`                                                | `true`                                                 | `false`: never answer; set `req.activelayer` and let the route decide.                                                                                                         |
| `onSpam`                                               | `422` JSON                                             | `(req, res, next, result) => void`: answer spam yourself.                                                                                                                      |
| `getBody`                                              | `req => req.body`                                      | Read the submission from somewhere else.                                                                                                                                       |
| `context`                                              | none                                                   | Extra scalar values to send along.                                                                                                                                             |
| `apiKey`, `timeoutMs`, `failOpen`, `onError`, `client` | see `@activelayer/core`                                | Client settings. Whatever `onError` throws or rejects with is ignored.                                                                                                         |

```js
protect({
  fields: { email: 'email', message: 'message' },
  onSpam: (req, res, next, result) => {
    res.status(422).render('contact', { error: 'Your message could not be sent.' });
  },
  onError: (error) => logger.warn({ code: error.code }, error.message),
});
```

## Client IP

The visitor's IP address is part of every check. It has to be the visitor's, and it has to come from a source the visitor cannot write: anyone can send an `X-Forwarded-For` header. **No forwarding header is believed unless you say that a proxy of yours writes it.**

By default the middleware uses `req.ip`, so Express' own [`trust proxy`](https://expressjs.com/en/guide/behind-proxies.html) setting decides. Without it, `req.ip` is the address of whatever connected to your app. That is right when the app is reached directly. Behind a reverse proxy it is the proxy's address, the same for every visitor, which is the most likely cause of false positives. So behind a proxy, say so:

```js
app.set('trust proxy', 1); // one reverse proxy (nginx, a load balancer) in front of the app
```

Alternatively, set `trustedProxy` on the middleware. It takes precedence over `req.ip`:

| `trustedProxy`                | Use it when                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `1`, `2`, …                   | That many reverse proxies you control sit in front (`x-forwarded-for`, counted from the right), and the app cannot be reached around them. |
| `{ header: 'fly-client-ip' }` | Your platform overwrites a header of its own with the client address.                                                                      |
| `'cloudflare'`                | Requests can reach the app through your Cloudflare zone and no other way (`cf-connecting-ip`). See below.                                  |
| `'vercel'`                    | The app runs on Vercel, which overwrites its forwarding headers.                                                                           |
| `'none'`                      | No proxy: use the socket address only.                                                                                                     |
| `'auto'`                      | The Vercel headers on Vercel, the socket address anywhere else. No other header is read.                                                   |

A number is only right when exactly that many proxies of your own sit in front, each appends the address it received the connection from to `x-forwarded-for`, and the app cannot be reached around them. Too high a number, or a way around the proxies, lets a visitor supply the address; too low a number yields a proxy's address for every visitor. The same holds for Express' `trust proxy`.

`'cloudflare'` is only safe with authenticated ingress for your zone: a Cloudflare Tunnel with no public access to the origin, or Authenticated Origin Pulls with a certificate of your zone or hostname. Allowing Cloudflare's IP ranges is not enough, because they are shared by all Cloudflare customers ([Cloudflare docs](https://developers.cloudflare.com/fundamentals/reference/http-headers/#trust-visitor-ip-headers)).

On Vercel, `'auto'` depends on the [`VERCEL` system environment variable](https://vercel.com/docs/environment-variables/system-environment-variables#vercel); with system environment variables disabled, use `'vercel'`.

More detail is in the [`@activelayer/core` README](../core/README.md#client-ip).

## Signals

Add the [`@activelayer/signals`](../signals) fields to your form to make detection considerably better. They are invisible to visitors. With server-rendered HTML:

```js
import { renderFieldsHtml } from '@activelayer/signals/fields';

res.send(`
  <form method="post" action="/contact">
    ...
    ${renderFieldsHtml()}
    <button type="submit">Send</button>
  </form>
  <script src="/vendor/activelayer/signals.js" defer></script>
`);
```

Serve `node_modules/@activelayer/signals/dist/activelayer-signals.min.js` at that URL. `protect()` picks the fields up from `req.body` on its own. Then set `expectSignals: true`, so a post that arrives without the fields is reported to the API as such.

## Fail open

If ActiveLayer does not answer within 2 seconds, or answers with an error, the request goes through with `req.activelayer.failedOpen === true`. Your forms keep working during an outage. Pass `onError` to log those cases.

With `failOpen: false` the error is passed to `next(error)` instead, and your Express error handler decides what the visitor sees.

## Fastify

Fastify can run the middleware through its Express compatibility layer, [`@fastify/express`](https://github.com/fastify/fastify-express). Express middleware runs before Fastify parses the body, so the body is parsed by the Express parser on the same path:

```js
import fastifyExpress from '@fastify/express';
import express from 'express';
import Fastify from 'fastify';
import { protect } from '@activelayer/express';

const fastify = Fastify();
await fastify.register(fastifyExpress);

fastify.use('/contact', express.urlencoded({ extended: false }));
fastify.use('/contact', protect({ fields: { email: 'email', message: 'message' } }));

// The Express parser consumed the stream: hand Fastify the parsed body.
fastify.addContentTypeParser('application/x-www-form-urlencoded', (request, payload, done) => {
  done(null, request.raw.body);
});

fastify.post('/contact', async (request) => {
  // Not spam. request.body is the parsed form; request.raw.activelayer is the result.
  return { ok: true };
});
```

This setup is covered by the package's tests. If you would rather not add the compatibility layer, call [`@activelayer/core`](../core) from a Fastify `preHandler` hook: `client.checkSubmission(request.body, { ip: request.ip, userAgent: request.headers['user-agent'] })`.

## Example

A complete server is in [`examples/express-form`](../../examples/express-form).

## License

MIT © Awesome Motive, Inc.
