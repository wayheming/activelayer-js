import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyHidingStyle,
  attach,
  autoAttach,
  collectSignals,
  getEnvironmentDetector,
  getHandle,
} from '../src/attach';
import { FIELD_CLASSES, FIELD_NAMES, renderFieldsHtml } from '../src/fields';
import type { BehavioralSignals, EnvironmentSignals } from '../src/types';

function form(inner = ''): HTMLFormElement {
  document.body.innerHTML = `<form><input name="email" />${inner}<button type="submit">Send</button></form>`;
  return document.querySelector('form') as HTMLFormElement;
}

function field(el: HTMLFormElement, kind: keyof typeof FIELD_CLASSES): HTMLInputElement | null {
  return el.querySelector<HTMLInputElement>('input.' + FIELD_CLASSES[kind]);
}

const cleanups: Array<() => void> = [];

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
});

describe('attach', () => {
  it('throws for anything that is not a form', () => {
    expect(() => attach(document.createElement('div') as unknown as HTMLFormElement)).toThrow(
      TypeError,
    );
  });

  it('creates the three fields and removes them on destroy', () => {
    const el = form();
    const handle = attach(el);
    expect(field(el, 'honeypot')?.name).toBe(FIELD_NAMES.honeypot);
    expect(field(el, 'behavioral')?.name).toBe(FIELD_NAMES.behavioral);
    expect(field(el, 'environment')?.name).toBe(FIELD_NAMES.environment);
    expect(field(el, 'honeypot')?.tabIndex).toBe(-1);

    handle.destroy();
    expect(el.querySelectorAll('input')).toHaveLength(1);
    expect(getHandle(el)).toBeUndefined();
  });

  it('is idempotent per form', () => {
    const el = form();
    const first = attach(el);
    cleanups.push(() => first.destroy());
    expect(attach(el)).toBe(first);
    expect(el.querySelectorAll('input.' + FIELD_CLASSES.behavioral)).toHaveLength(1);
  });

  it('reuses server-rendered fields and keeps them on destroy', () => {
    const el = form(renderFieldsHtml());
    const handle = attach(el);
    expect(el.querySelectorAll('input')).toHaveLength(4);
    handle.destroy();
    expect(el.querySelectorAll('input')).toHaveLength(4);
  });

  it('skips the signals that are switched off', () => {
    const el = form();
    const handle = attach(el, { behavioral: false, environment: false });
    cleanups.push(() => handle.destroy());
    expect(field(el, 'honeypot')).not.toBeNull();
    expect(field(el, 'behavioral')).toBeNull();
    expect(field(el, 'environment')).toBeNull();
    expect(Object.keys(handle.sync())).toEqual([FIELD_NAMES.honeypot]);
  });

  it('does not create fields with injectFields: false', () => {
    const el = form(renderFieldsHtml({ behavioral: false, environment: false }));
    const handle = attach(el, { injectFields: false });
    cleanups.push(() => handle.destroy());
    expect(field(el, 'behavioral')).toBeNull();
    expect(Object.keys(handle.sync())).toEqual([FIELD_NAMES.honeypot]);
  });

  it('serialises the signals into the fields on submit', async () => {
    const el = form();
    const handle = attach(el);
    cleanups.push(() => handle.destroy());
    await handle.ready;

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
    el.dispatchEvent(new Event('submit', { cancelable: true }));

    const behavioral = JSON.parse(field(el, 'behavioral')?.value ?? '') as BehavioralSignals;
    expect(behavioral.keypress_count).toBe(1);
    expect(behavioral.form_submit).toBeGreaterThan(0);
    expect(behavioral.input_begin).toBeLessThanOrEqual(behavioral.form_submit as number);

    const environment = JSON.parse(field(el, 'environment')?.value ?? '') as EnvironmentSignals;
    expect(environment.check_timestamp).toBeGreaterThan(0);
    expect(typeof environment.webdriver).toBe('boolean');
    expect(field(el, 'honeypot')?.value).toBe('');
  });

  it('serialises on a click on the submit button, before any submit handler', () => {
    const el = form();
    const handle = attach(el);
    cleanups.push(() => handle.destroy());
    (el.querySelector('button') as HTMLElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    );
    expect(field(el, 'behavioral')?.value).toContain('"form_submit"');
  });

  it('sends a timestamp-only environment field when detection has not finished', () => {
    const el = form();
    const handle = attach(el);
    cleanups.push(() => handle.destroy());
    const values = handle.sync();
    const environment = JSON.parse(values[FIELD_NAMES.environment] ?? '') as Record<
      string,
      unknown
    >;
    expect(environment.check_timestamp).toBeGreaterThan(0);
  });

  it('collect() returns a serialisable object keyed by field name', async () => {
    const el = form();
    const values = await collectSignals(el);
    cleanups.push(() => getHandle(el)?.destroy());

    expect(Object.keys(values).sort()).toEqual(
      [FIELD_NAMES.honeypot, FIELD_NAMES.behavioral, FIELD_NAMES.environment].sort(),
    );
    const roundTrip = JSON.parse(JSON.stringify(values)) as typeof values;
    expect(roundTrip).toEqual(values);

    const environment = JSON.parse(values[FIELD_NAMES.environment] ?? '') as EnvironmentSignals;
    expect(environment).toHaveProperty('canvas_suspicious');
    expect(environment).toHaveProperty('worker_ua_available');
  });

  it('fills in FormData built from the form', () => {
    const el = form();
    const handle = attach(el);
    cleanups.push(() => handle.destroy());

    const formData = new FormData();
    const event = new Event('formdata') as Event & { formData: FormData };
    Object.defineProperty(event, 'formData', { value: formData });
    el.dispatchEvent(event);

    expect(formData.get(FIELD_NAMES.behavioral)).toContain('"keypress_count"');
    expect(formData.get(FIELD_NAMES.environment)).toContain('"check_timestamp"');
  });

  it('announces every value it writes with a bubbling input event', async () => {
    const el = form();
    const seen: string[] = [];
    el.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement;
      seen.push(`${target.name}:${target.value === '' ? 'empty' : 'filled'}`);
    });

    const handle = attach(el);
    cleanups.push(() => handle.destroy());
    await handle.ready;
    expect(seen).toEqual([`${FIELD_NAMES.environment}:filled`]);

    handle.sync();
    expect(seen).toContain(`${FIELD_NAMES.behavioral}:filled`);

    // Writing the same value again is not announced.
    const count = seen.filter((entry) => entry.startsWith(FIELD_NAMES.environment)).length;
    handle.sync();
    expect(seen.filter((entry) => entry.startsWith(FIELD_NAMES.environment))).toHaveLength(count);
  });

  it('collects the environment again once the result is older than 30 minutes', async () => {
    const el = form();
    const handle = attach(el);
    cleanups.push(() => handle.destroy());
    await handle.ready;

    const detector = getEnvironmentDetector();
    const first = detector.result;
    expect(first).not.toBeNull();

    const realNow = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(realNow + 31 * 60 * 1000);
    try {
      // The old result is still sent while the new one is collected.
      const stale = JSON.parse(handle.sync()[FIELD_NAMES.environment] ?? '') as EnvironmentSignals;
      expect(stale.check_timestamp).toBe(first?.check_timestamp);
      expect(stale).toHaveProperty('canvas_suspicious');

      await detector.refresh();
      const fresh = JSON.parse(handle.sync()[FIELD_NAMES.environment] ?? '') as EnvironmentSignals;
      expect(fresh.check_timestamp).toBe(realNow + 31 * 60 * 1000);
    } finally {
      now.mockRestore();
      detector.clearCache();
    }
  });

  it('reports the honeypot value a bot typed', () => {
    const el = form();
    const handle = attach(el);
    cleanups.push(() => handle.destroy());
    (field(el, 'honeypot') as HTMLInputElement).value = 'spam@example.com';
    expect(handle.sync()[FIELD_NAMES.honeypot]).toBe('spam@example.com');
  });
});

describe('hiding the fields without inline style attributes', () => {
  // That a strict policy really lets these through is checked in a browser (e2e).
  it('sets each hiding property with priority on the fields it creates', () => {
    const el = form();
    cleanups.push(attach(el).destroy);

    const wrappers = el.querySelectorAll<HTMLElement>('.activelayer-offscreen');
    expect(wrappers).toHaveLength(3);
    for (const wrapper of wrappers) {
      expect(wrapper.style.getPropertyValue('position')).toBe('absolute');
      expect(wrapper.style.getPropertyValue('left')).toBe('-9999px');
      expect(wrapper.style.getPropertyPriority('left')).toBe('important');
      expect(wrapper.style.getPropertyValue('display')).toBe('');
    }
  });

  it('hides server-rendered wrappers whose inline style a policy would have blocked', () => {
    const el = form(renderFieldsHtml({ inlineStyle: false }));
    const wrapper = el.querySelector<HTMLElement>('.activelayer-hp-wrap') as HTMLElement;
    expect(wrapper.style.getPropertyValue('position')).toBe('');

    cleanups.push(attach(el, { injectFields: false }).destroy);

    for (const hidden of el.querySelectorAll<HTMLElement>('.activelayer-offscreen')) {
      expect(hidden.style.getPropertyValue('position')).toBe('absolute');
      expect(hidden.style.getPropertyPriority('opacity')).toBe('important');
    }
  });

  it('applyHidingStyle() adds the class and the declarations', () => {
    const div = document.createElement('div');
    applyHidingStyle(div);
    expect(div.classList.contains('activelayer-offscreen')).toBe(true);
    expect(div.style.getPropertyValue('pointer-events')).toBe('none');
  });
});

describe('autoAttach', () => {
  it('attaches to forms that opted in and ignores the others', () => {
    document.body.innerHTML = `
      <form id="a" data-activelayer></form>
      <form id="b"></form>
      <form id="c" data-activelayer="off"></form>
      <form id="d" data-activelayer="honeypot"></form>
      <form id="e">${renderFieldsHtml({ environment: false })}</form>`;
    const stop = autoAttach({ observe: false });
    cleanups.push(stop);
    const get = (id: string): HTMLFormElement => document.getElementById(id) as HTMLFormElement;

    expect(get('a').querySelectorAll('input')).toHaveLength(3);
    expect(getHandle(get('b'))).toBeUndefined();
    expect(getHandle(get('c'))).toBeUndefined();
    expect(get('d').querySelectorAll('input')).toHaveLength(1);
    expect(getHandle(get('e'))).toBeDefined();
    expect(get('e').querySelectorAll('input')).toHaveLength(2);

    stop();
    expect(get('a').querySelectorAll('input')).toHaveLength(0);
    expect(getHandle(get('e'))).toBeUndefined();
  });

  it('picks up forms added later and lets go of removed ones', async () => {
    const stop = autoAttach();
    cleanups.push(stop);

    const el = document.createElement('form');
    el.setAttribute('data-activelayer', '');
    document.body.appendChild(el);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const handle = getHandle(el);
    expect(handle).toBeDefined();

    el.remove();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getHandle(el)).toBeUndefined();
  });
});
