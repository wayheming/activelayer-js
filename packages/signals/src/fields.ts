/**
 * Field names, CSS classes and markup shared by the browser collector and the
 * server SDKs. This module never touches the DOM, so it is safe to import on
 * the server (SSR, Edge, Node).
 *
 * The names match the ActiveLayer WordPress plugin, so every ActiveLayer
 * integration speaks the same wire format.
 */

/** `name` attributes of the three signal fields. */
export const FIELD_NAMES = {
  honeypot: 'al_hp_email',
  behavioral: 'activelayer_behavioral_signals',
  environment: 'activelayer_env_signals',
} as const;

/** CSS classes the collector uses to find the signal inputs. */
export const FIELD_CLASSES = {
  honeypot: 'activelayer-hp-field',
  behavioral: 'activelayer-behavioral-signals',
  environment: 'activelayer-env-signals',
} as const;

/** CSS classes of the wrappers that keep the signal inputs off screen. */
export const WRAPPER_CLASSES = {
  honeypot: 'activelayer-hp-wrap',
  behavioral: 'activelayer-behavioral-wrap',
  environment: 'activelayer-env-wrap',
} as const;

export type SignalKind = keyof typeof FIELD_NAMES;

export const SIGNAL_KINDS: readonly SignalKind[] = ['environment', 'behavioral', 'honeypot'];

/**
 * CSS class that keeps an element off screen. The rule is in the stylesheet
 * `@activelayer/signals/styles.css`, which also covers the wrapper classes.
 */
export const OFFSCREEN_CLASS = 'activelayer-offscreen';

/**
 * The declarations that keep a wrapper off screen without `display:none`.
 * The same ones are in `styles.css`; a test keeps the two in step.
 */
export const HIDING_DECLARATIONS: readonly (readonly [property: string, value: string])[] = [
  ['position', 'absolute'],
  ['left', '-9999px'],
  ['top', '-9999px'],
  ['width', '1px'],
  ['height', '1px'],
  ['overflow', 'hidden'],
  ['opacity', '0'],
  ['pointer-events', 'none'],
];

/**
 * The hiding declarations as an inline style. A Content Security Policy
 * whose `style-src` has no `'unsafe-inline'` blocks inline styles: load
 * `@activelayer/signals/styles.css` on such pages.
 */
export const HIDING_STYLE = HIDING_DECLARATIONS.map(
  ([property, value]) => `${property}:${value}!important;`,
).join('');

/** The same hiding style as an object, for React and other JSX renderers. */
export const HIDING_STYLE_OBJECT = {
  position: 'absolute',
  left: '-9999px',
  top: '-9999px',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  opacity: 0,
  pointerEvents: 'none',
} as const;

export const HONEYPOT_LABEL = 'Leave this field empty';

export interface FieldSelection {
  /** Render the honeypot field. Default `true`. */
  honeypot?: boolean;
  /** Render the behavioral signals field. Default `true`. */
  behavioral?: boolean;
  /** Render the environment signals field. Default `true`. */
  environment?: boolean;
}

export interface RenderFieldsOptions extends FieldSelection {
  /**
   * Hide the fields with an inline style as well as with the CSS class.
   * Default `true`. Set it to `false` on pages whose Content Security Policy
   * blocks inline styles, and load `@activelayer/signals/styles.css` there.
   */
  inlineStyle?: boolean;
}

/**
 * The values a form posts for the signal fields: the object equivalent of the
 * hidden fields, keyed by field name. Send it as part of a JSON body when the
 * form is not submitted as form data.
 */
export interface SignalFieldValues {
  al_hp_email?: string;
  activelayer_behavioral_signals?: string;
  activelayer_env_signals?: string;
}

/**
 * Markup of the signal fields, for stacks that render HTML on the server
 * (Blade, Twig, plain HTML). Put it inside the `<form>`; the collector script
 * finds the inputs by class and fills them in.
 *
 * The wrappers are kept off screen by a CSS class and, unless
 * `inlineStyle: false`, by an inline style too.
 */
export function renderFieldsHtml(selection: RenderFieldsOptions = {}): string {
  // The class is styled by styles.css; the inline style is the fallback for
  // pages that do not load it.
  const style = selection.inlineStyle === false ? '' : ` style="${HIDING_STYLE}"`;
  const wrap = (kind: SignalKind, inner: string): string =>
    `<div class="${WRAPPER_CLASSES[kind]} ${OFFSCREEN_CLASS}" aria-hidden="true"${style}>${inner}</div>`;
  const input = (kind: SignalKind, type: string): string =>
    `<input type="${type}" name="${FIELD_NAMES[kind]}" value="" class="${FIELD_CLASSES[kind]}" autocomplete="off" tabindex="-1" />`;

  let html = '';
  if (selection.environment !== false) {
    html += wrap('environment', input('environment', 'text'));
  }
  if (selection.behavioral !== false) {
    html += wrap('behavioral', input('behavioral', 'text'));
  }
  if (selection.honeypot !== false) {
    html += wrap(
      'honeypot',
      `<label class="activelayer-sr-only">${HONEYPOT_LABEL}</label>${input('honeypot', 'email')}`,
    );
  }
  return html;
}
