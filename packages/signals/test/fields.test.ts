import { describe, expect, it } from 'vitest';
import { FIELD_CLASSES, FIELD_NAMES, renderFieldsHtml } from '../src/fields';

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
