import { describe, expect, it } from 'vitest';
import {
  FIELD_NAMES,
  MAX_INDEX_STRING_LENGTH,
  MAX_SIGNAL_FIELD_LENGTH,
  MAX_TIMING_STRING_LENGTH,
  normalizeBehavioralSignals,
  normalizeEnvironmentSignals,
  normalizeHoneypotSignals,
  parseSignals,
  toIndexString,
  toTimingString,
} from '../src/signals';

const NOW = Date.parse('2026-06-01T12:00:00Z');

function behavioral(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    input_begin: NOW - 20000,
    form_submit: NOW - 500,
    keypress_count: 3,
    keypress_timings: [
      [80, 0],
      [95, 140],
      [70, 210],
    ],
    modifier_keys: [0],
    correction_keys: [2],
    keystroke_variance: 105.56,
    click_count: 2,
    click_timings: [
      [90, 0],
      [110, 3200],
    ],
    move_count: 14,
    move_timings: [
      [50, 12.5],
      [52, 30.1],
    ],
    mouse_efficiency: 0.83,
    touch_count: 0,
    touch_timings: [],
    touchmove_count: 0,
    scroll_count: 1,
    focus_count: 3,
    page_click_count: 0,
    text_selection_count: 0,
    screen_info: {
      width: 1920,
      height: 1080,
      availWidth: 1920,
      availHeight: 1040,
      colorDepth: 24,
      pixelRatio: 2,
    },
    timezone: -120,
    has_touch: false,
    hardware_concurrency: 8,
    device_memory: 8,
    connection_type: '4g',
    connection_downlink: 10,
    connection_rtt: 50,
    collection_errors: [],
    honeypot_filled: false,
    ...overrides,
  };
}

function environment(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    webdriver: false,
    automation_framework: null,
    headless_ua: false,
    no_plugins: false,
    no_languages: false,
    chrome_runtime_missing: false,
    webgl_anomaly: false,
    permissions_inconsistent: false,
    cdp_stack_trace_leak: false,
    cdp_console_debug_leak: false,
    no_outer_dimensions: false,
    inner_equals_outer: false,
    client_hints_headless: false,
    canvas_hash: '-5f3a9c21',
    canvas_suspicious: false,
    audio_sample_rate: 48000,
    audio_suspicious: false,
    fonts_detected_count: 7,
    fonts_suspicious: false,
    media_devices_available: true,
    webrtc_available: true,
    screen_suspicious: false,
    no_battery_api: false,
    no_connection_api: false,
    worker_ua_available: true,
    worker_ua_mismatch: false,
    worker_platform_mismatch: false,
    emoji_rendered: true,
    emoji_os_mismatch: false,
    emoji_hash: 'k3j2',
    webgl_rendering_hash: 'abc',
    webgl_rendering_noise: 0.0123,
    webgl_rendering_suspicious: false,
    check_timestamp: NOW - 30000,
    ...overrides,
  };
}

describe('timing and index strings', () => {
  it('serialises timing arrays as "a,b;a,b"', () => {
    expect(
      toTimingString([
        [80, 0],
        [95, 140.5],
      ]),
    ).toBe('80,0;95,140.5');
    expect(toTimingString([])).toBe('');
    expect(toTimingString(undefined)).toBe('');
    expect(toTimingString([1, 2, 3])).toBe('1;2;3');
  });

  it('drops everything that is not a number', () => {
    expect(
      toTimingString([
        [80, 'x'],
        ['<b>', null],
        [1, 2],
      ]),
    ).toBe('80;1,2');
    expect(toTimingString('80,0;<script>alert(1)</script>95,140;')).toBe('80,0;195,140');
  });

  it('serialises indexes as "a;b;c"', () => {
    expect(toIndexString([0, 4, 9])).toBe('0;4;9');
    expect(toIndexString([1.9, 'x', '7'])).toBe('1;7');
    expect(toIndexString('1;2;a;3;')).toBe('1;2;;3');
  });

  it('caps the length at a complete sample', () => {
    const timings = Array.from({ length: 5000 }, () => [123, 456]);
    const out = toTimingString(timings);
    expect(out.length).toBeLessThanOrEqual(MAX_TIMING_STRING_LENGTH);
    expect(out.endsWith('123,456')).toBe(true);

    const indexes = toIndexString(Array.from({ length: 5000 }, (_, i) => i));
    expect(indexes.length).toBeLessThanOrEqual(MAX_INDEX_STRING_LENGTH);
    expect(indexes).toMatch(/^\d+(;\d+)*$/);
  });
});

describe('normalizeBehavioralSignals', () => {
  it('shapes the collector output for the API', () => {
    const out = normalizeBehavioralSignals(JSON.stringify(behavioral()), NOW);
    expect(out).toEqual({
      input_begin: NOW - 20000,
      form_submit: NOW - 500,
      keypress_count: 3,
      keypress_timings: '80,0;95,140;70,210',
      modifier_keys: '0',
      correction_keys: '2',
      keystroke_variance: 105.56,
      click_count: 2,
      click_timings: '90,0;110,3200',
      move_count: 14,
      move_timings: '50,12.5;52,30.1',
      mouse_efficiency: 0.83,
      touch_count: 0,
      touch_timings: '',
      touchmove_count: 0,
      has_touch: false,
      scroll_count: 1,
      focus_count: 3,
      page_click_count: 0,
      text_selection_count: 0,
      screen_info: {
        width: 1920,
        height: 1080,
        availWidth: 1920,
        availHeight: 1040,
        colorDepth: 24,
        pixelRatio: 2,
      },
      timezone: -120,
      hardware_concurrency: 8,
      device_memory: 8,
      connection_type: '4g',
      connection_downlink: 10,
      connection_rtt: 50,
    });
  });

  it('does not forward the honeypot or error fields of the raw object', () => {
    const out = normalizeBehavioralSignals(
      behavioral({ honeypot_value: 'x', evil: '<script>' }),
      NOW,
    );
    expect(out).not.toHaveProperty('honeypot_value');
    expect(out).not.toHaveProperty('collection_errors');
    expect(out).not.toHaveProperty('evil');
  });

  it('accepts an object as well as a JSON string', () => {
    expect(normalizeBehavioralSignals(behavioral(), NOW)).toMatchObject({ keypress_count: 3 });
  });

  it('rejects stale, future and inconsistent timestamps', () => {
    const check = (overrides: Record<string, unknown>): unknown =>
      normalizeBehavioralSignals(behavioral(overrides), NOW);

    expect(check({ form_submit: 0 })).toBeNull();
    expect(check({ form_submit: null })).toBeNull();
    expect(check({ form_submit: NOW + 60000 })).toBeNull();
    expect(check({ form_submit: NOW - 2 * 60 * 60 * 1000, input_begin: 0 })).toBeNull();
    expect(check({ input_begin: NOW, form_submit: NOW - 1000 })).toBeNull();
    // A little clock drift is fine.
    expect(check({ form_submit: NOW + 3000 })).not.toBeNull();
    // No interaction at all is still a valid report.
    expect(check({ input_begin: null })).toMatchObject({ input_begin: 0 });
  });

  it('rejects malformed input', () => {
    for (const value of ['', 'not json', '[]', '{}', 'null', '42', undefined, null, 42, []]) {
      expect(normalizeBehavioralSignals(value, NOW), String(value)).toBeNull();
    }
  });

  it('coerces hostile values to safe ones', () => {
    const out = normalizeBehavioralSignals(
      behavioral({
        keypress_count: '12abc',
        click_count: { $gt: 1 },
        move_count: '17',
        connection_type: 'WIFI<script>',
        screen_info: { width: '<b>', height: 100 },
        timezone: 'UTC',
        keystroke_variance: 'NaN',
      }),
      NOW,
    );
    expect(out).toMatchObject({
      keypress_count: 0,
      click_count: 0,
      move_count: 17,
      connection_type: null,
      screen_info: null,
      timezone: null,
      keystroke_variance: null,
    });
  });

  it('refuses an oversized field without parsing it', () => {
    const huge = JSON.stringify(behavioral({ padding: 'x'.repeat(MAX_SIGNAL_FIELD_LENGTH) }));
    expect(huge.length).toBeGreaterThan(MAX_SIGNAL_FIELD_LENGTH);
    expect(normalizeBehavioralSignals(huge, NOW)).toBeNull();
  });
});

describe('normalizeEnvironmentSignals', () => {
  it('shapes the detector output for the API, without the timestamp', () => {
    const out = normalizeEnvironmentSignals(JSON.stringify(environment()), NOW);
    expect(out).toMatchObject({
      webdriver: false,
      automation_framework: null,
      canvas_hash: '-5f3a9c21',
      audio_sample_rate: 48000,
      fonts_detected_count: 7,
      webgl_rendering_noise: 0.0123,
      emoji_hash: 'k3j2',
      worker_ua_available: true,
    });
    expect(out).not.toHaveProperty('check_timestamp');
    expect(Object.keys(out ?? {})).toHaveLength(33);
  });

  it('only passes known automation framework names', () => {
    expect(
      normalizeEnvironmentSignals(environment({ automation_framework: 'playwright' }), NOW),
    ).toMatchObject({ automation_framework: 'playwright' });
    expect(
      normalizeEnvironmentSignals(environment({ automation_framework: '<img onerror=x>' }), NOW),
    ).toMatchObject({ automation_framework: null });
  });

  it('accepts the timestamp-only object sent before detection finished', () => {
    const out = normalizeEnvironmentSignals({ check_timestamp: NOW - 10 }, NOW);
    expect(out).toMatchObject({ webdriver: false, canvas_hash: null, fonts_detected_count: 0 });
  });

  it('rejects missing, stale and future timestamps', () => {
    expect(normalizeEnvironmentSignals({ webdriver: false }, NOW)).toBeNull();
    expect(normalizeEnvironmentSignals(environment({ check_timestamp: 0 }), NOW)).toBeNull();
    expect(
      normalizeEnvironmentSignals(environment({ check_timestamp: NOW + 60000 }), NOW),
    ).toBeNull();
    expect(
      normalizeEnvironmentSignals(environment({ check_timestamp: NOW - 61 * 60 * 1000 }), NOW),
    ).toBeNull();
    expect(normalizeEnvironmentSignals('{bad', NOW)).toBeNull();
  });

  it('cleans and caps the hash strings', () => {
    const out = normalizeEnvironmentSignals(
      environment({ canvas_hash: '<b>abc</b>\n' + 'z'.repeat(500), emoji_hash: 42 }),
      NOW,
    );
    expect((out?.canvas_hash as string).length).toBeLessThanOrEqual(64);
    expect(out?.canvas_hash).not.toContain('<');
    expect(out?.emoji_hash).toBeNull();
  });
});

describe('normalizeHoneypotSignals', () => {
  it('reports an empty honeypot as not filled', () => {
    expect(normalizeHoneypotSignals('')).toEqual({
      honeypot_filled: false,
      honeypot_value: '',
      honeypot_prefilled: false,
      honeypot_focused: false,
      honeypot_focus_time: null,
      honeypot_input_time: null,
    });
    expect(normalizeHoneypotSignals('   ')).toMatchObject({ honeypot_filled: false });
  });

  it('reports a filled honeypot, with a cleaned and capped value', () => {
    expect(normalizeHoneypotSignals('bot@example.com')).toMatchObject({
      honeypot_filled: true,
      honeypot_value: 'bot@example.com',
    });
    const out = normalizeHoneypotSignals('<a href="x">buy</a>\r\n' + 'a'.repeat(1000));
    expect(out.honeypot_filled).toBe(true);
    expect(String(out.honeypot_value).length).toBeLessThanOrEqual(255);
    expect(out.honeypot_value).not.toMatch(/[<\r\n]/);
  });

  it('treats a non-text value as filled', () => {
    expect(normalizeHoneypotSignals(['a'])).toMatchObject({
      honeypot_filled: true,
      honeypot_value: '',
    });
  });
});

describe('parseSignals', () => {
  function post(fields: Record<string, string>): FormData {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      form.set(key, value);
    }
    return form;
  }

  const full = (): FormData =>
    post({
      [FIELD_NAMES.honeypot]: '',
      [FIELD_NAMES.behavioral]: JSON.stringify(behavioral()),
      [FIELD_NAMES.environment]: JSON.stringify(environment()),
    });

  it('builds the full signal context from a healthy submission', () => {
    const context = parseSignals(full(), { now: NOW });
    expect(context.honeypot_signals).toMatchObject({ honeypot_filled: false });
    expect(context.behavioral_signals).toMatchObject({ keypress_timings: '80,0;95,140;70,210' });
    expect(context.environment_signals).toMatchObject({ webdriver: false });
    expect(context.signal_integrity).toEqual({
      environment: 'ok',
      behavioral: 'ok',
      honeypot: 'present',
    });
    expect(context).not.toHaveProperty('signals_stripped');
  });

  it('reads URLSearchParams and plain objects the same way', () => {
    const params = new URLSearchParams();
    full().forEach((value, key) => params.set(key, String(value)));
    expect(parseSignals(params, { now: NOW })).toEqual(parseSignals(full(), { now: NOW }));

    const body: Record<string, unknown> = {};
    full().forEach((value, key) => {
      body[key] = value;
    });
    expect(parseSignals(body, { now: NOW })).toEqual(parseSignals(full(), { now: NOW }));
  });

  it('sends nothing for a form without signal fields', () => {
    expect(parseSignals(post({ email: 'a@b.co' }), { now: NOW })).toEqual({});
    expect(parseSignals(null)).toEqual({});
    expect(parseSignals(undefined)).toEqual({});
  });

  it('by default treats a missing field as switched off', () => {
    const context = parseSignals(post({ [FIELD_NAMES.honeypot]: '' }), { now: NOW });
    expect(context.signal_integrity).toEqual({ honeypot: 'present' });
    expect(context).not.toHaveProperty('signals_stripped');
  });

  it('flags fields that were posted empty: the page scripts did not run', () => {
    const context = parseSignals(
      post({
        [FIELD_NAMES.honeypot]: '',
        [FIELD_NAMES.behavioral]: '',
        [FIELD_NAMES.environment]: '  ',
      }),
      { now: NOW },
    );
    expect(context.signal_integrity).toEqual({
      environment: 'empty',
      behavioral: 'empty',
      honeypot: 'present',
    });
    expect(context.signals_stripped).toBe(true);
    expect(context).not.toHaveProperty('behavioral_signals');
    expect(context).not.toHaveProperty('environment_signals');
  });

  it('with expect: true flags fields that were removed from the post', () => {
    const context = parseSignals(post({ email: 'a@b.co' }), { expect: true, now: NOW });
    expect(context.signal_integrity).toEqual({
      environment: 'absent',
      behavioral: 'absent',
      honeypot: 'absent',
    });
    expect(context.signals_stripped).toBe(true);
    expect(context).not.toHaveProperty('honeypot_signals');
  });

  it('with a list only expects the listed signals', () => {
    const context = parseSignals(full(), { expect: ['honeypot'], now: NOW });
    expect(context.signal_integrity).toEqual({ honeypot: 'present' });
    expect(context).not.toHaveProperty('behavioral_signals');
    expect(context).not.toHaveProperty('environment_signals');
  });

  it('with expect: false ignores the signal fields', () => {
    expect(parseSignals(full(), { expect: false, now: NOW })).toEqual({});
  });

  it('keeps integrity "ok" but drops signals that fail validation', () => {
    const context = parseSignals(
      post({
        [FIELD_NAMES.behavioral]: JSON.stringify(
          behavioral({ form_submit: NOW - 2 * 60 * 60 * 1000 }),
        ),
        [FIELD_NAMES.environment]: 'not json',
      }),
      { now: NOW },
    );
    expect(context.signal_integrity).toEqual({ environment: 'ok', behavioral: 'ok' });
    expect(context).not.toHaveProperty('behavioral_signals');
    expect(context).not.toHaveProperty('environment_signals');
  });

  it('reports a filled honeypot', () => {
    const context = parseSignals(post({ [FIELD_NAMES.honeypot]: 'bot@example.com' }), { now: NOW });
    expect(context.honeypot_signals).toMatchObject({
      honeypot_filled: true,
      honeypot_value: 'bot@example.com',
    });
  });
});

describe('signal text and Unicode', () => {
  it('does not cut a character in half at the length limit', () => {
    // 254 letters, then a two-unit character that straddles the 255 limit.
    const value = 'a'.repeat(254) + '\u{1F600}';
    const out = normalizeHoneypotSignals(value);
    expect(out.honeypot_value).toBe('a'.repeat(254));
    expect(JSON.stringify(out)).not.toMatch(/\\ud[89ab]/i);
  });
});

describe('repeated signal fields', () => {
  it('refuses a signal field that was posted twice', () => {
    const form = new FormData();
    form.append(FIELD_NAMES.honeypot, '');
    form.append(FIELD_NAMES.honeypot, 'bot@example.com');
    expect(() => parseSignals(form)).toThrowError(/more than once/);
  });
});
