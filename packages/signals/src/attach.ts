import { BehavioralCollector } from './behavioral/collector';
import { EnvironmentDetector } from './environment/detector';
import {
  FIELD_CLASSES,
  FIELD_NAMES,
  HIDING_DECLARATIONS,
  HONEYPOT_LABEL,
  OFFSCREEN_CLASS,
  SIGNAL_KINDS,
  WRAPPER_CLASSES,
  type FieldSelection,
  type SignalFieldValues,
  type SignalKind,
} from './fields';

export interface AttachOptions extends FieldSelection {
  /**
   * Create the signal fields that the form does not contain yet. Default
   * `true`. Set it to `false` when the server already rendered the fields and
   * a missing one means that signal is switched off.
   */
  injectFields?: boolean;
}

export interface SignalsHandle {
  /** The form this handle collects from. */
  readonly form: HTMLFormElement;
  /** Resolves once the environment signals are available. Never rejects. */
  readonly ready: Promise<void>;
  /**
   * Write the current signals into the form's fields and return them. This
   * runs automatically when the form is submitted.
   */
  sync(): SignalFieldValues;
  /**
   * Wait for the environment signals, then return the signals as a plain
   * object keyed by field name. Use it when you send the form as JSON.
   */
  collect(): Promise<SignalFieldValues>;
  /** Stop collecting, remove the listeners and the fields this handle created. */
  destroy(): void;
}

/** Environment signals older than this are collected again before they are sent. */
const ENVIRONMENT_REFRESH_MS = 30 * 60 * 1000;

const SUBMIT_BUTTON_SELECTOR =
  'button:not([type]), button[type="submit"], input[type="submit"], input[type="image"]';

const handles = new WeakMap<HTMLFormElement, SignalsHandle>();

let sharedDetector: EnvironmentDetector | null = null;

/** The page-wide environment detector. The environment is the same for every form. */
export function getEnvironmentDetector(): EnvironmentDetector {
  if (!sharedDetector) {
    sharedDetector = new EnvironmentDetector();
  }
  return sharedDetector;
}

/**
 * Keep an element off screen by setting each property through the CSSOM.
 * Unlike a `style` attribute, that is allowed by a Content Security Policy
 * that blocks inline styles, so the fields are hidden as soon as the script
 * runs, with or without the stylesheet.
 */
export function applyHidingStyle(element: HTMLElement): void {
  element.classList.add(OFFSCREEN_CLASS);
  for (const [property, value] of HIDING_DECLARATIONS) {
    element.style.setProperty(property, value, 'important');
  }
}

/** The wrapper of a signal input, when it has one of ours. */
function wrapperOf(input: HTMLInputElement): HTMLElement | null {
  const selector = SIGNAL_KINDS.map((kind) => '.' + WRAPPER_CLASSES[kind]).join(',');
  return input.closest<HTMLElement>(selector);
}

function createField(kind: SignalKind): { wrapper: HTMLElement; input: HTMLInputElement } {
  const wrapper = document.createElement('div');
  wrapper.className = WRAPPER_CLASSES[kind];
  wrapper.setAttribute('aria-hidden', 'true');
  applyHidingStyle(wrapper);

  const input = document.createElement('input');
  input.type = kind === 'honeypot' ? 'email' : 'text';
  input.name = FIELD_NAMES[kind];
  input.className = FIELD_CLASSES[kind];
  input.autocomplete = 'off';
  input.tabIndex = -1;

  if (kind === 'honeypot') {
    const label = document.createElement('label');
    label.className = 'activelayer-sr-only';
    label.textContent = HONEYPOT_LABEL;
    wrapper.appendChild(label);
  }
  wrapper.appendChild(input);

  return { wrapper, input };
}

/**
 * Write a value into a signal field and announce it with a bubbling `input`
 * event, the way typing would. Libraries that mirror field values into their
 * own state (Livewire `wire:model`, Alpine `x-model`, Vue `v-model`) listen
 * for that event and would otherwise never see the value.
 */
function setFieldValue(input: HTMLInputElement, value: string): void {
  if (input.value === value) {
    return;
  }
  input.value = value;
  try {
    input.dispatchEvent(new Event('input', { bubbles: true }));
  } catch (e) {
    // A listener that throws must not stop the form from being submitted.
  }
}

/**
 * Start collecting signals from a form. The signal fields are created when the
 * form does not have them, and they are filled in whenever the form is
 * submitted. Calling it again for the same form returns the same handle.
 */
export function attach(form: HTMLFormElement, options: AttachOptions = {}): SignalsHandle {
  if (typeof HTMLFormElement === 'undefined' || !(form instanceof HTMLFormElement)) {
    throw new TypeError('ActiveLayer signals: attach() expects a <form> element.');
  }

  const existing = handles.get(form);
  if (existing) {
    return existing;
  }

  const inject = options.injectFields !== false;
  const inputs: Partial<Record<SignalKind, HTMLInputElement>> = {};
  const created: HTMLElement[] = [];

  for (const kind of SIGNAL_KINDS) {
    if (options[kind] === false) {
      continue;
    }
    let input = form.querySelector<HTMLInputElement>('input.' + FIELD_CLASSES[kind]);
    if (!input && inject) {
      const field = createField(kind);
      form.appendChild(field.wrapper);
      created.push(field.wrapper);
      input = field.input;
    }
    if (input) {
      inputs[kind] = input;
      // Fields the server rendered: their inline style may have been blocked
      // by the page's Content Security Policy.
      const wrapper = wrapperOf(input);
      if (wrapper) {
        applyHidingStyle(wrapper);
      }
    }
  }

  const behavioralEnabled = options.behavioral !== false && (inject || !!inputs.behavioral);
  const environmentEnabled = options.environment !== false && (inject || !!inputs.environment);

  // The collector looks the honeypot up when it starts, so it starts after the fields exist.
  let collector: BehavioralCollector | null = null;
  if (behavioralEnabled) {
    collector = new BehavioralCollector();
    if (!collector.init(form)) {
      collector = null;
    }
  }

  const detector = environmentEnabled ? getEnvironmentDetector() : null;
  let destroyed = false;

  const environmentValue = (): string => {
    const result = detector ? detector.result : null;
    // Detection is asynchronous. A submission that beats it still proves that scripts ran.
    return JSON.stringify(result || { check_timestamp: Date.now() });
  };

  const writeEnvironment = (): void => {
    if (!destroyed && inputs.environment) {
      setFieldValue(inputs.environment, environmentValue());
    }
  };

  const detectEnvironment = (): Promise<void> => {
    if (!detector) {
      return Promise.resolve();
    }
    return detector.detect().then(writeEnvironment, () => {});
  };

  /** Collect the environment again when the cached result is getting old. */
  const refreshEnvironment = (): void => {
    const result = detector ? detector.result : null;
    if (detector && result && Date.now() - result.check_timestamp > ENVIRONMENT_REFRESH_MS) {
      // The old result keeps being used until the new one is in.
      void detector.refresh().then(writeEnvironment, () => {});
    }
  };

  const values = (): SignalFieldValues => {
    const out: SignalFieldValues = {};
    if (inputs.honeypot) {
      out[FIELD_NAMES.honeypot] = inputs.honeypot.value;
    }
    if (collector) {
      out[FIELD_NAMES.behavioral] = JSON.stringify(collector.getSignals());
    }
    if (detector) {
      out[FIELD_NAMES.environment] = environmentValue();
    }
    return out;
  };

  const sync = (): SignalFieldValues => {
    refreshEnvironment();
    const out = values();
    const behavioral = out[FIELD_NAMES.behavioral];
    const environment = out[FIELD_NAMES.environment];
    if (inputs.behavioral && behavioral !== undefined) {
      setFieldValue(inputs.behavioral, behavioral);
    }
    if (inputs.environment && environment !== undefined) {
      setFieldValue(inputs.environment, environment);
    }
    return out;
  };

  const onSubmit = (): void => {
    sync();
  };
  const onClick = (event: Event): void => {
    const target = event.target as Element | null;
    if (target && typeof target.closest === 'function' && target.closest(SUBMIT_BUTTON_SELECTOR)) {
      sync();
    }
  };
  const onChange = (): void => {
    sync();
  };
  const onFocusIn = (): void => {
    refreshEnvironment();
  };
  // Covers every way of building FormData from the form, including framework form actions.
  const onFormData = (event: Event): void => {
    const formData = (event as FormDataEvent).formData;
    if (!formData) {
      return;
    }
    const out = values();
    const behavioral = out[FIELD_NAMES.behavioral];
    const environment = out[FIELD_NAMES.environment];
    if (behavioral !== undefined && (inputs.behavioral || inject)) {
      formData.set(FIELD_NAMES.behavioral, behavioral);
    }
    if (environment !== undefined && (inputs.environment || inject)) {
      formData.set(FIELD_NAMES.environment, environment);
    }
  };

  form.addEventListener('submit', onSubmit, true);
  form.addEventListener('click', onClick, true);
  form.addEventListener('change', onChange, true);
  form.addEventListener('focusin', onFocusIn, true);
  form.addEventListener('formdata', onFormData);

  const ready = detectEnvironment();

  const handle: SignalsHandle = {
    form,
    ready,
    sync,
    collect(): Promise<SignalFieldValues> {
      return detectEnvironment().then(sync);
    },
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      form.removeEventListener('submit', onSubmit, true);
      form.removeEventListener('click', onClick, true);
      form.removeEventListener('change', onChange, true);
      form.removeEventListener('focusin', onFocusIn, true);
      form.removeEventListener('formdata', onFormData);
      if (collector) {
        collector.destroy();
      }
      for (const wrapper of created) {
        if (wrapper.parentNode) {
          wrapper.parentNode.removeChild(wrapper);
        }
      }
      if (handles.get(form) === handle) {
        handles.delete(form);
      }
    },
  };

  handles.set(form, handle);
  return handle;
}

/** The handle of a form that is already attached, if any. */
export function getHandle(form: HTMLFormElement): SignalsHandle | undefined {
  return handles.get(form);
}

/**
 * Collect the signals of a form as a plain object keyed by field name,
 * attaching to the form first when needed.
 */
export function collectSignals(
  form: HTMLFormElement,
  options?: AttachOptions,
): Promise<SignalFieldValues> {
  return attach(form, options).collect();
}

export interface AutoAttachOptions {
  /** Where to look for forms. Default `document`. */
  root?: Document | Element;
  /** Keep watching for forms added later. Default `true`. */
  observe?: boolean;
}

const OPT_IN_ATTRIBUTE = 'data-activelayer';
const FIELD_SELECTOR = SIGNAL_KINDS.map((kind) => 'input.' + FIELD_CLASSES[kind]).join(',');

function attachIfMarked(form: HTMLFormElement, tracked: Set<SignalsHandle>): void {
  if (handles.has(form)) {
    return;
  }

  const optIn = form.getAttribute(OPT_IN_ATTRIBUTE);
  if (optIn !== null) {
    const value = optIn.trim().toLowerCase();
    if (value === 'off' || value === 'false') {
      return;
    }
    // An empty value means every signal; otherwise a comma-separated list.
    const kinds = value === '' || value === 'true' ? null : value.split(/[\s,]+/);
    tracked.add(
      attach(form, {
        honeypot: !kinds || kinds.includes('honeypot'),
        behavioral: !kinds || kinds.includes('behavioral'),
        environment: !kinds || kinds.includes('environment'),
      }),
    );
    return;
  }

  // Server-rendered fields: collect exactly the signals whose field is there.
  if (form.querySelector(FIELD_SELECTOR)) {
    tracked.add(attach(form, { injectFields: false }));
  }
}

/**
 * Attach to every form that opted in, now and as forms are added to the page.
 * A form opts in with a `data-activelayer` attribute or by containing the
 * server-rendered signal fields. Returns a function that stops everything.
 */
export function autoAttach(options: AutoAttachOptions = {}): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }

  const root = options.root || document;
  const tracked = new Set<SignalsHandle>();

  const scan = (node: Document | Element): void => {
    if (typeof HTMLFormElement !== 'undefined' && node instanceof HTMLFormElement) {
      attachIfMarked(node, tracked);
    }
    node.querySelectorAll('form').forEach((form) => attachIfMarked(form, tracked));
    // Fields added to a form that is already on the page.
    const parentForm = 'closest' in node ? node.closest('form') : null;
    if (parentForm) {
      attachIfMarked(parentForm, tracked);
    }
  };

  scan(root);

  let observer: MutationObserver | null = null;
  if (options.observe !== false && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === 1) {
            scan(node as Element);
          }
        });
      }
      // Forms that left the page would otherwise keep their document listeners.
      tracked.forEach((handle) => {
        if (!handle.form.isConnected) {
          handle.destroy();
          tracked.delete(handle);
        }
      });
    });
    const target = root === document ? document.documentElement : (root as Element);
    observer.observe(target, { childList: true, subtree: true });
  }

  return (): void => {
    if (observer) {
      observer.disconnect();
    }
    tracked.forEach((handle) => handle.destroy());
    tracked.clear();
  };
}
