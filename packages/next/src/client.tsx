import {
  FIELD_CLASSES,
  FIELD_NAMES,
  HIDING_STYLE_OBJECT,
  HONEYPOT_LABEL,
  OFFSCREEN_CLASS,
  WRAPPER_CLASSES,
  applyHidingStyle,
  attach,
} from '@activelayer/signals';
import { useEffect, useRef, type CSSProperties, type ReactElement } from 'react';

export interface ActiveLayerSignalsProps {
  /** Render and collect the honeypot field. Default `true`. */
  honeypot?: boolean;
  /** Render and collect the behavioral signals field. Default `true`. */
  behavioral?: boolean;
  /** Render and collect the environment signals field. Default `true`. */
  environment?: boolean;
  /**
   * Hide the fields with an inline style as well as with the CSS class.
   * Default `true`. Set it to `false` when your Content Security Policy
   * blocks inline styles, and import `@activelayer/next/styles.css` in your
   * root layout.
   */
  inlineStyle?: boolean;
}

const hiddenStyle: CSSProperties = HIDING_STYLE_OBJECT;

/**
 * Renders the ActiveLayer signal fields and fills them in. Put it anywhere
 * inside a `<form>`; `checkSubmission()` reads the fields on the server.
 *
 * The fields are part of the server-rendered HTML, so a submission made
 * without running the page's scripts is recognisable as such.
 *
 * ```tsx
 * <form action={send}>
 *   <input name="email" type="email" />
 *   <ActiveLayerSignals />
 *   <button type="submit">Send</button>
 * </form>
 * ```
 */
export function ActiveLayerSignals({
  honeypot = true,
  behavioral = true,
  environment = true,
  inlineStyle = true,
}: ActiveLayerSignalsProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  // The class is styled by styles.css; the inline style is the fallback for
  // apps that do not import it.
  const hidden = inlineStyle ? hiddenStyle : undefined;

  useEffect(() => {
    // Set through the CSSOM, which a Content Security Policy allows even
    // when it blocked the inline style of the server-rendered markup.
    if (ref.current) {
      applyHidingStyle(ref.current);
    }

    const form = ref.current ? ref.current.closest('form') : null;
    if (!form) {
      if (process.env.NODE_ENV !== 'production') {
        console.warn('<ActiveLayerSignals /> must be rendered inside a <form>.');
      }
      return;
    }

    // The fields are rendered below, so the collector must not add its own.
    const handle = attach(form, { honeypot, behavioral, environment, injectFields: false });
    return () => handle.destroy();
  }, [honeypot, behavioral, environment]);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={OFFSCREEN_CLASS}
      style={hidden}
      data-activelayer-signals=""
    >
      {environment ? (
        <div className={`${WRAPPER_CLASSES.environment} ${OFFSCREEN_CLASS}`} style={hidden}>
          <input
            type="text"
            name={FIELD_NAMES.environment}
            className={FIELD_CLASSES.environment}
            defaultValue=""
            autoComplete="off"
            tabIndex={-1}
          />
        </div>
      ) : null}
      {behavioral ? (
        <div className={`${WRAPPER_CLASSES.behavioral} ${OFFSCREEN_CLASS}`} style={hidden}>
          <input
            type="text"
            name={FIELD_NAMES.behavioral}
            className={FIELD_CLASSES.behavioral}
            defaultValue=""
            autoComplete="off"
            tabIndex={-1}
          />
        </div>
      ) : null}
      {honeypot ? (
        <div className={`${WRAPPER_CLASSES.honeypot} ${OFFSCREEN_CLASS}`} style={hidden}>
          <label>
            {HONEYPOT_LABEL}
            <input
              type="email"
              name={FIELD_NAMES.honeypot}
              className={FIELD_CLASSES.honeypot}
              defaultValue=""
              autoComplete="off"
              tabIndex={-1}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}

export default ActiveLayerSignals;
