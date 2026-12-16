import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BehavioralCollector, MAX_TIMING_SAMPLES } from '../src/behavioral/collector';
import { FIELD_CLASSES } from '../src/fields';

function buildForm(): HTMLFormElement {
  document.body.innerHTML = `
    <p id="outside">Outside</p>
    <form>
      <input name="name" />
      <textarea name="message"></textarea>
      <input type="hidden" name="token" />
      <input type="email" class="${FIELD_CLASSES.honeypot}" name="al_hp_email" />
      <button type="submit">Send</button>
    </form>`;
  return document.querySelector('form') as HTMLFormElement;
}

function key(form: HTMLFormElement, type: 'keydown' | 'keyup', init: KeyboardEventInit): void {
  form.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init }));
}

describe('BehavioralCollector', () => {
  let form: HTMLFormElement;
  let collector: BehavioralCollector;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    form = buildForm();
    collector = new BehavioralCollector();
    expect(collector.init(form)).toBe(true);
  });

  afterEach(() => {
    collector.destroy();
    vi.useRealTimers();
  });

  it('rejects anything that is not a form', () => {
    const other = new BehavioralCollector();
    expect(other.init(document.createElement('div') as unknown as HTMLFormElement)).toBe(false);
    expect(other.initialized).toBe(false);
    expect(other.signals.collection_errors).toHaveLength(1);
  });

  it('records key press durations and intervals, never the keys themselves', () => {
    key(form, 'keydown', { key: 'a' });
    vi.advanceTimersByTime(80);
    key(form, 'keyup', { key: 'a' });
    vi.advanceTimersByTime(120);
    key(form, 'keydown', { key: 'b' });
    vi.advanceTimersByTime(60);
    key(form, 'keyup', { key: 'b' });

    const signals = collector.getSignals();
    expect(signals.keypress_count).toBe(2);
    expect(signals.keypress_timings).toEqual([
      [80, 0],
      [60, 180],
    ]);
    expect(JSON.stringify(signals)).not.toMatch(/"a"|"b"/);
    expect(signals.input_begin).toBe(Date.parse('2026-01-01T00:00:00Z'));
    expect(signals.form_submit).toBe(Date.now());
  });

  it('ignores bare modifier keys and indexes corrections and modified presses', () => {
    key(form, 'keydown', { key: 'Shift' });
    key(form, 'keyup', { key: 'Shift' });
    key(form, 'keydown', { key: 'A', shiftKey: true });
    key(form, 'keyup', { key: 'A', shiftKey: true });
    key(form, 'keydown', { key: 'Backspace' });
    key(form, 'keyup', { key: 'Backspace' });

    const signals = collector.getSignals();
    expect(signals.keypress_count).toBe(2);
    expect(signals.modifier_keys).toEqual([0]);
    expect(signals.correction_keys).toEqual([1]);
  });

  it('derives the keystroke variance from three or more presses', () => {
    for (const duration of [10, 20, 40]) {
      key(form, 'keydown', { key: 'x' });
      vi.advanceTimersByTime(duration);
      key(form, 'keyup', { key: 'x' });
    }
    expect(collector.getSignals().keystroke_variance).toBe(155.56);
  });

  it('records clicks, throttled mouse moves and the path efficiency', () => {
    form.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    vi.advanceTimersByTime(90);
    form.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    const move = (x: number, y: number): void => {
      vi.advanceTimersByTime(60);
      form.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
    };
    move(0, 0);
    move(30, 40);
    form.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 31, clientY: 41 }));
    move(60, 80);

    const signals = collector.getSignals();
    expect(signals.click_count).toBe(1);
    expect(signals.click_timings).toEqual([[90, 0]]);
    expect(signals.move_count).toBe(3);
    expect(signals.move_timings).toEqual([
      [60, 50],
      [60, 50],
    ]);
    expect(signals.mouse_efficiency).toBe(1);
  });

  it('counts focus on visible controls only', () => {
    const focus = (selector: string): void => {
      (form.querySelector(selector) as HTMLElement).dispatchEvent(
        new FocusEvent('focusin', { bubbles: true }),
      );
    };
    focus('input[name="name"]');
    focus('textarea');
    focus('input[type="hidden"]');
    focus('button');
    expect(collector.getSignals().focus_count).toBe(2);
  });

  it('counts clicks outside the form and scroll sessions', () => {
    (document.getElementById('outside') as HTMLElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    (form.querySelector('button') as HTMLElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );

    vi.advanceTimersByTime(100);
    document.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(60);
    document.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(200);

    const signals = collector.getSignals();
    expect(signals.page_click_count).toBe(1);
    expect(signals.scroll_count).toBe(1);
  });

  it('records touches', () => {
    form.dispatchEvent(new Event('touchstart', { bubbles: true }));
    vi.advanceTimersByTime(70);
    form.dispatchEvent(new Event('touchend', { bubbles: true }));
    vi.advanceTimersByTime(70);
    form.dispatchEvent(new Event('touchmove', { bubbles: true }));

    const signals = collector.getSignals();
    expect(signals.touch_count).toBe(1);
    expect(signals.touch_timings).toEqual([[70, 0]]);
    expect(signals.touchmove_count).toBe(1);
  });

  it('notices honeypot focus and input', () => {
    const honeypot = form.querySelector('.' + FIELD_CLASSES.honeypot) as HTMLInputElement;
    honeypot.dispatchEvent(new FocusEvent('focus'));
    honeypot.value = 'bot@example.com';
    honeypot.dispatchEvent(new Event('input', { bubbles: true }));

    const signals = collector.getSignals();
    expect(signals.honeypot_focused).toBe(true);
    expect(signals.honeypot_filled).toBe(true);
    expect(signals.honeypot_value).toBe('bot@example.com');
    expect(signals.honeypot_prefilled).toBe(false);
  });

  it('notices a honeypot that was filled in before it started', () => {
    collector.destroy();
    (form.querySelector('.' + FIELD_CLASSES.honeypot) as HTMLInputElement).value = 'x';
    collector.init(form);
    expect(collector.getSignals().honeypot_prefilled).toBe(true);
  });

  it('collects device facts', () => {
    const signals = collector.getSignals();
    expect(signals.screen_info).toMatchObject({ width: expect.any(Number) });
    expect(typeof signals.timezone).toBe('number');
    expect(typeof signals.has_touch).toBe('boolean');
  });

  it('stops listening after destroy', () => {
    collector.destroy();
    key(form, 'keydown', { key: 'a' });
    key(form, 'keyup', { key: 'a' });
    expect(collector.signals.keypress_count).toBe(0);
    expect(collector.initialized).toBe(false);
  });

  describe('size limits', () => {
    it('caps every timing array, however long the session', () => {
      for (let i = 0; i < 1500; i++) {
        vi.advanceTimersByTime(60);
        key(form, 'keydown', { key: 'Backspace', shiftKey: true });
        key(form, 'keyup', { key: 'Backspace', shiftKey: true });
        form.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        form.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        form.dispatchEvent(
          new MouseEvent('mousemove', { bubbles: true, clientX: i * 3, clientY: i * 7 }),
        );
        form.dispatchEvent(new Event('touchstart', { bubbles: true }));
        form.dispatchEvent(new Event('touchend', { bubbles: true }));
      }

      const signals = collector.getSignals();
      expect(signals.keypress_count).toBe(1500);
      expect(signals.move_count).toBe(1500);

      for (const name of [
        'keypress_timings',
        'click_timings',
        'move_timings',
        'touch_timings',
        'modifier_keys',
        'correction_keys',
      ] as const) {
        expect(signals[name].length).toBeLessThanOrEqual(MAX_TIMING_SAMPLES);
      }

      // The internal buffers are bounded too, so memory cannot grow without limit.
      expect(collector.signals.move_timings.length).toBeLessThanOrEqual(500);
      expect(collector.signals.click_timings.length).toBeLessThanOrEqual(200);
      expect(collector.signals.touch_timings.length).toBeLessThanOrEqual(200);

      // The serialised field stays small enough for any form post.
      expect(JSON.stringify(signals).length).toBeLessThan(8 * 1024);
    });
  });
});
