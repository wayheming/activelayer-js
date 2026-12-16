# Express example

A server-rendered contact form protected by ActiveLayer, in one file: [`server.js`](server.js).

- The form is plain HTML. The signal fields come from `renderFieldsHtml()`, and the standalone signals script fills them in. No bundler.
- `protect()` checks the post before the route runs. Spam gets the form back with an error message.

## Run it

From the repository root:

```sh
pnpm install
pnpm build                                  # build the packages the example uses
cd examples/express-form
cp .env.example .env                        # put your API key into .env
node --env-file=.env server.js
```

Open http://localhost:3000. Without an API key the form still works: every check fails open, and the reason is logged by the `onError` callback.

In your own project, install the packages from npm instead: `npm install @activelayer/express @activelayer/signals`.
