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

/** Inline style that hides a wrapper from people without using `display:none`. */
export const HIDING_STYLE =
  'position:absolute!important;left:-9999px!important;top:-9999px!important;' +
  'width:1px!important;height:1px!important;overflow:hidden!important;' +
  'opacity:0!important;pointer-events:none!important;';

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
 */
export function renderFieldsHtml(selection: FieldSelection = {}): string {
  const wrap = (kind: SignalKind, inner: string): string =>
    `<div class="${WRAPPER_CLASSES[kind]}" aria-hidden="true" style="${HIDING_STYLE}">${inner}</div>`;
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
