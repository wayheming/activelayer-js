import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FIELD_CLASSES,
  FIELD_NAMES,
  HIDING_DECLARATIONS,
  HIDING_STYLE,
  HIDING_STYLE_OBJECT,
  OFFSCREEN_CLASS,
  WRAPPER_CLASSES,
  renderFieldsHtml,
} from '../src/fields';

describe('field constants', () => {
  it('uses the same field names as the other ActiveLayer integrations', () => {
    expect(FIELD_NAMES).toEqual({
      honeypot: 'al_hp_email',
      behavioral: 'activelayer_behavioral_signals',
      environment: 'activelayer_env_signals',
    });
  });
});

describe('renderFieldsHtml', () => {
  it('renders the three fields by default', () => {
    const html = renderFieldsHtml();
    for (const kind of ['honeypot', 'behavioral', 'environment'] as const) {
      expect(html).toContain(`name="${FIELD_NAMES[kind]}"`);
      expect(html).toContain(`class="${FIELD_CLASSES[kind]}"`);
    }
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('tabindex="-1"');
    expect(html).not.toContain('type="hidden"');
  });

  it('leaves out the fields that are switched off', () => {
    const html = renderFieldsHtml({ behavioral: false, environment: false });
    expect(html).toContain(FIELD_NAMES.honeypot);
    expect(html).not.toContain(FIELD_NAMES.behavioral);
    expect(html).not.toContain(FIELD_NAMES.environment);
  });

  it('produces markup the collector can find', () => {
    document.body.innerHTML = `<form>${renderFieldsHtml()}</form>`;
    expect(document.querySelectorAll('form input')).toHaveLength(3);
    expect(document.querySelector('input.' + FIELD_CLASSES.honeypot)).not.toBeNull();
  });
});

describe('hiding the fields', () => {
  it('gives every wrapper the off-screen class and, by default, the inline style', () => {
    const html = renderFieldsHtml();
    expect(html.match(/activelayer-offscreen/g)).toHaveLength(3);
    expect(html.match(/ style="/g)).toHaveLength(3);
    expect(html).toContain(`style="${HIDING_STYLE}"`);
  });

  it('renders no inline style with inlineStyle: false, for a strict style-src policy', () => {
    const html = renderFieldsHtml({ inlineStyle: false });
    expect(html).not.toContain('style');
    expect(html).toContain(`class="${WRAPPER_CLASSES.honeypot} ${OFFSCREEN_CLASS}"`);
    expect(html.match(/activelayer-offscreen/g)).toHaveLength(3);
  });

  it('keeps the inline style, the style object and the stylesheet in step', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
    const rule = /\{([^}]*)\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''));
    const declared = (rule?.[1] ?? '')
      .split(';')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.replace(/\s*:\s*/, ':').replace(/\s*!important/, '!important'));

    expect(declared).toEqual(HIDING_DECLARATIONS.map(([p, v]) => `${p}:${v}!important`));
    expect(HIDING_STYLE).toBe(declared.join(';') + ';');
    expect(Object.keys(HIDING_STYLE_OBJECT)).toHaveLength(HIDING_DECLARATIONS.length);

    // The stylesheet covers the class and each wrapper, so older markup works too.
    for (const name of [OFFSCREEN_CLASS, ...Object.values(WRAPPER_CLASSES)]) {
      expect(css).toContain('.' + name);
    }
    // Off screen, never display:none.
    expect(declared.join(';')).not.toMatch(/display|visibility/);
  });
});
