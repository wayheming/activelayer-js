# @activelayer/signals

Browser collector for the [ActiveLayer](https://activelayer.com) honeypot, behavioral and environment signals. It runs silently next to your form: no CAPTCHA, no puzzle, nothing for your visitors to do.

The signals travel with the form in three fields. Your server passes them to the ActiveLayer API together with the submission, using [`@activelayer/core`](../core), [`@activelayer/next`](../next), [`@activelayer/express`](../express) or the Laravel package.

- Works with any stack: a bundler import, or one standalone script file.
- Small: about 24 kB minified (about 9 kB gzipped), no dependencies.
- Private by design: it records timings and counts, never what was typed. It sets no cookies and stores nothing on the device.

## The three fields

Every ActiveLayer integration uses the same field names, so the server side always knows where to look.

| Signal      | Field `name`                     | Input class                      | Content                                    |
| ----------- | -------------------------------- | -------------------------------- | ------------------------------------------ |
| Honeypot    | `al_hp_email`                    | `activelayer-hp-field`           | Stays empty. Only bots fill it in.         |
| Behavioral  | `activelayer_behavioral_signals` | `activelayer-behavioral-signals` | JSON string, written when the form is sent |
| Environment | `activelayer_env_signals`        | `activelayer-env-signals`        | JSON string, written shortly after load    |

The fields are ordinary text inputs kept off screen by a wrapper (not `type="hidden"` and not `display:none`).

## With a bundler

```sh
npm install @activelayer/signals
```

```ts
import { attach } from '@activelayer/signals';

const form = document.querySelector('form#contact');
const signals = attach(form);
```

`attach()` adds the three fields to the form if they are not there, starts collecting, and fills the fields in every time the form is submitted. Call `signals.destroy()` when the form goes away (for example when a component unmounts).

Using Next.js? `@activelayer/next` ships an `<ActiveLayerSignals />` component that does this for you.

### Forms sent as JSON

If you send the form yourself with `fetch`, ask for the signals as a plain object and spread it into the body. The keys are the field names above.

```ts
import { collectSignals } from '@activelayer/signals';

const signals = await collectSignals(form);

await fetch('/api/contact', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, message, ...signals }),
});
```

## Standalone script (plain HTML, Laravel, any server-rendered stack)

The package ships a self-contained file that needs no bundler:

| File                              | Use                                                                                                                               |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `dist/activelayer-signals.min.js` | Minified. This is the one to embed or copy.                                                                                       |
| `dist/activelayer-signals.js`     | Readable, for debugging.                                                                                                          |
| `dist/activelayer-signals.css`    | Stylesheet that keeps the fields off screen. Needed with a strict Content Security Policy, see [below](#content-security-policy). |

It is also exported as `@activelayer/signals/standalone`. To vendor it into another project, copy `node_modules/@activelayer/signals/dist/activelayer-signals.min.js` (for example to `public/vendor/activelayer/signals.js`).

```html
<form method="post" action="/contact" data-activelayer>
  <input name="email" type="email" />
  <textarea name="message"></textarea>
  <button type="submit">Send</button>
</form>

<script src="/vendor/activelayer/signals.js" defer></script>
```

The script attaches to a form in either of two cases:

1. **The form has a `data-activelayer` attribute.** The script creates the three fields. Pass a list to pick signals (`data-activelayer="honeypot,behavioral"`), or `data-activelayer="off"` to skip a form.
2. **The form already contains the fields.** When your server renders the markup below, the script fills in exactly the fields it finds and adds none. This is the better option when you can render HTML on the server: the fields exist even when scripts are blocked, and the server can tell the difference.

Forms added to the page later (modals, client-side navigation) are picked up automatically, and forms removed from the page are cleaned up.

### Field markup for server templates

`renderFieldsHtml()` returns this markup; it lives in `@activelayer/signals/fields`, which is safe to import on a server. Put it anywhere inside the `<form>`:

```html
<div
  class="activelayer-env-wrap activelayer-offscreen"
  aria-hidden="true"
  style="position:absolute!important;left:-9999px!important;top:-9999px!important;width:1px!important;height:1px!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important;"
>
  <input
    type="text"
    name="activelayer_env_signals"
    value=""
    class="activelayer-env-signals"
    autocomplete="off"
    tabindex="-1"
  />
</div>
<div
  class="activelayer-behavioral-wrap activelayer-offscreen"
  aria-hidden="true"
  style="position:absolute!important;left:-9999px!important;top:-9999px!important;width:1px!important;height:1px!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important;"
>
  <input
    type="text"
    name="activelayer_behavioral_signals"
    value=""
    class="activelayer-behavioral-signals"
    autocomplete="off"
    tabindex="-1"
  />
</div>
<div
  class="activelayer-hp-wrap activelayer-offscreen"
  aria-hidden="true"
  style="position:absolute!important;left:-9999px!important;top:-9999px!important;width:1px!important;height:1px!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important;"
>
  <label class="activelayer-sr-only">Leave this field empty</label
  ><input
    type="email"
    name="al_hp_email"
    value=""
    class="activelayer-hp-field"
    autocomplete="off"
    tabindex="-1"
  />
</div>
```

The script finds the inputs by their class, so keep the classes and the names as they are.

### Content Security Policy

The wrappers are kept off screen in three ways, so that one of them always applies:

1. **The stylesheet** `@activelayer/signals/styles.css` (the same file as `dist/activelayer-signals.css`). It has one rule, for `.activelayer-offscreen` and the three wrapper classes.
2. **An inline `style` attribute** in the markup above. This is the fallback for pages that do not load the stylesheet.
3. **The script**, which sets the same properties on every wrapper it finds or creates. It does so through the CSSOM, which a Content Security Policy does not restrict.

A policy whose `style-src` has no `'unsafe-inline'` blocks the inline attribute (2). Fields the script creates itself (`data-activelayer`) stay hidden, but server-rendered fields would be visible until the script has run, and stay visible if it never does. With such a policy, load the stylesheet and leave the inline style out:

```html
<link rel="stylesheet" href="/vendor/activelayer/signals.css" />
```

```js
import '@activelayer/signals/styles.css'; // with a bundler
renderFieldsHtml({ inlineStyle: false }); // markup without style attributes
```

If you write the markup by hand, drop the `style` attributes and keep the classes. Copy `node_modules/@activelayer/signals/dist/activelayer-signals.css` next to the script when you vendor it. Keep the rule as it is: the fields are moved off screen on purpose, not hidden with `display: none`.

### `window.ActiveLayer`

The standalone script exposes the whole API on `window.ActiveLayer`: `attach(form)`, `collectSignals(form)`, `autoAttach()`, `getHandle(form)`, `FIELD_NAMES`, `VERSION`, and `stop()` to detach from every form. Add `data-auto="false"` to the script tag to switch the automatic start off and call `ActiveLayer.attach(form)` yourself.

## When the fields are written

- **Environment field:** as soon as the environment checks finish, usually well under a second after the script starts, and again when the form is submitted.
- **Behavioral field:** when the form is submitted (on the `submit` event and on a click on a submit button, both in the capture phase, so the value is there before your own handlers run), and whenever a field of the form fires `change`.
- **`FormData`:** the collector also listens for the form's `formdata` event, so `new FormData(form)` always contains fresh values. This covers framework form actions.

**Every write is followed by a bubbling `input` event on the field.** Libraries that mirror field values into their own state need that event to notice the value: Livewire (`wire:model`), Filament forms, Alpine (`x-model`) and Vue (`v-model`) all work without extra code.

## API

```ts
attach(form, options?): SignalsHandle
collectSignals(form, options?): Promise<SignalFieldValues>
autoAttach(options?): () => void          // returns a stop function
getHandle(form): SignalsHandle | undefined
renderFieldsHtml(selection?): string
```

`options` for `attach` and `collectSignals`:

| Option         | Default | Meaning                                                                     |
| -------------- | ------- | --------------------------------------------------------------------------- |
| `honeypot`     | `true`  | Collect the honeypot signal.                                                |
| `behavioral`   | `true`  | Collect the behavioral signals.                                             |
| `environment`  | `true`  | Collect the environment signals.                                            |
| `injectFields` | `true`  | Create missing fields. With `false`, a missing field switches a signal off. |

A `SignalsHandle` has `form`, `ready` (a promise that resolves when the environment signals are in), `sync()` (write the fields now and return the values), `collect()` (wait for `ready`, then `sync()`), and `destroy()`.

The lower-level `BehavioralCollector` and `EnvironmentDetector` classes are exported too, along with TypeScript types for both signal objects.

## Good to know

- **Content Security Policy.** One environment check starts a short-lived Web Worker from a `blob:` URL. If your policy forbids that (`worker-src`), the check reports "not available" and everything else keeps working. For a `style-src` without `'unsafe-inline'`, load the stylesheet: see [Content Security Policy](#content-security-policy).
- **Console.** Two checks call `console.debug`, which browsers hide unless verbose logging is on.
- **Long-lived pages.** Signals older than an hour are ignored by the server. The collector refreshes the environment signals on its own when they get old.
- **Never trust the browser.** These fields can be forged or removed. The server SDKs validate everything and report missing fields to the API.

## License

MIT © Awesome Motive, Inc. Parts of the collector are a port of the client scripts of the ActiveLayer WordPress plugin.
