import { fileURLToPath } from 'node:url';
import { protect } from '@activelayer/express';
import { renderFieldsHtml } from '@activelayer/signals/fields';
import express from 'express';

const app = express();

// Say what sits in front of the app, so the visitor's IP address is right.
// A wrong client IP is the most likely cause of false positives.
//   app.set('trust proxy', 1)       one reverse proxy of your own
//   protect({ trustedProxy: 'cloudflare' })   behind Cloudflare
// This example is reached directly, so the default (the socket address) is right.

// The standalone signals script, served from the installed package.
const signalsScript = fileURLToPath(import.meta.resolve('@activelayer/signals/standalone'));
app.get('/vendor/activelayer/signals.js', (_req, res) => {
  res.sendFile(signalsScript);
});

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );

const page = (body) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ActiveLayer + Express example</title>
    <style>
      body { font-family: system-ui, sans-serif; line-height: 1.5; max-width: 34rem; margin: 0 auto; padding: 1.5rem 1rem; }
      form { display: grid; gap: 1rem; position: relative; }
      label { display: grid; gap: 0.25rem; font-weight: 600; }
      input, textarea, button { font: inherit; padding: 0.5rem 0.75rem; }
      button { justify-self: start; }
    </style>
  </head>
  <body>
    ${body}
  </body>
</html>`;

const form = (error = '') =>
  page(`
    <h1>Contact</h1>
    ${error ? `<p role="alert">${escapeHtml(error)}</p>` : ''}
    <form method="post" action="/contact">
      <label>Name <input name="name" autocomplete="name" /></label>
      <label>Email <input name="email" type="email" autocomplete="email" required /></label>
      <label>Message <textarea name="message" rows="5" required></textarea></label>
      ${renderFieldsHtml()}
      <button type="submit">Send message</button>
    </form>
    <script src="/vendor/activelayer/signals.js" defer></script>
  `);

app.get('/', (_req, res) => {
  res.send(form());
});

app.post(
  '/contact',
  // protect() needs a parsed body, so the body parser comes first.
  express.urlencoded({ extended: false }),
  protect({
    fields: { name: 'name', email: 'email', message: 'message' },
    type: 'form',
    formId: 'contact',
    // The form renders the signal fields, so they must be in every post.
    expectSignals: true,
    // Checks fail open. This is where you find out that one did.
    onError: (error) => console.warn(`[activelayer] ${error.code}: ${error.message}`),
    // Show the form again instead of the default 422 JSON response.
    onSpam: (_req, res, _next, result) => {
      console.info(`[contact] rejected as spam (${result.detectionId})`);
      res.status(422).send(form('Your message could not be sent. Please try again later.'));
    },
  }),
  (req, res) => {
    // Not spam: deliver the message. The result of the check is on req.activelayer.
    console.info(`[contact] message from ${req.body.email}`);
    res.send(page('<h1>Thank you</h1><p>Your message has been sent.</p>'));
  },
);

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Listening on http://localhost:${port}`);
});
