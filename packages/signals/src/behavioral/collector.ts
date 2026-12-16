import type { BehavioralSignals } from '../types';
import {
  collectDeviceInfo,
  trackFocus,
  trackHoneypot,
  trackKeypresses,
  trackMouse,
  trackPageInteraction,
  trackScroll,
  trackTouch,
  type MouseTracker,
  type Tracker,
} from './trackers';
import { calculateVariance, sampleArray } from './utils';

/** Most timing samples kept per signal. */
export const MAX_TIMING_SAMPLES = 100;

const MAX_COLLECTION_ERRORS = 20;

export function createEmptyBehavioralSignals(): BehavioralSignals {
  return {
    input_begin: null,
    form_submit: null,

    keypress_count: 0,
    keypress_timings: [],
    modifier_keys: [],
    correction_keys: [],
    keystroke_variance: null,

    click_count: 0,
    click_timings: [],

    move_count: 0,
    move_timings: [],
    mouse_efficiency: null,

    touch_count: 0,
    touch_timings: [],
    touchmove_count: 0,

    scroll_count: 0,
    focus_count: 0,
    page_click_count: 0,
    text_selection_count: 0,

    screen_info: null,
    timezone: null,
    has_touch: false,
    hardware_concurrency: null,
    device_memory: null,
    connection_type: null,
    connection_downlink: null,
    connection_rtt: null,

    collection_errors: [],

    honeypot_filled: false,
    honeypot_value: null,
    honeypot_prefilled: false,
    honeypot_focused: false,
    honeypot_focus_time: null,
    honeypot_input_time: null,
  };
}

/**
 * Collects behavioral signals (key presses, pointer, touch, scroll, focus)
 * from one form. It only records timings and counts, never what was typed.
 */
export class BehavioralCollector {
  /** The live signals object. Use {@link getSignals} to read a submission-ready copy. */
  signals: BehavioralSignals = createEmptyBehavioralSignals();

  private form: HTMLFormElement | null = null;
  private trackers: Tracker[] = [];
  private mouse: MouseTracker | null = null;

  /** True once {@link init} succeeded and until {@link destroy}. */
  get initialized(): boolean {
    return this.form !== null;
  }

  /** Start collecting from `form`. Returns `false` when the form is not usable. */
  init(form: HTMLFormElement): boolean {
    if (typeof HTMLFormElement === 'undefined' || !(form instanceof HTMLFormElement)) {
      this.logError('init', 'Invalid form element provided');
      return false;
    }

    this.destroy();
    this.signals = createEmptyBehavioralSignals();

    const signals = this.signals;
    const markInputBegin = (): void => {
      if (signals.input_begin === null) {
        signals.input_begin = Date.now();
      }
    };
    const logError = this.logError.bind(this);

    try {
      this.mouse = trackMouse(form, signals, markInputBegin);
      this.trackers = [
        trackKeypresses(form, signals, markInputBegin, MAX_TIMING_SAMPLES),
        this.mouse,
        trackTouch(form, signals, markInputBegin),
        trackScroll(signals, markInputBegin),
        trackFocus(form, signals, markInputBegin),
        trackPageInteraction(form, signals, markInputBegin, logError),
        trackHoneypot(form, signals),
      ];
      collectDeviceInfo(signals, logError);
      this.form = form;
      return true;
    } catch (e) {
      this.logError('init', (e as Error).message);
      this.detachAll();
      return false;
    }
  }

  /** Stop collecting and remove every event listener. */
  destroy(): void {
    this.detachAll();
    this.form = null;
  }

  /**
   * A submission-ready copy of the signals: stamps `form_submit`, derives the
   * variance and efficiency, and caps every timing array.
   */
  getSignals(): BehavioralSignals {
    const signals = this.signals;
    signals.form_submit = Date.now();

    if (signals.keypress_timings.length >= 3) {
      signals.keystroke_variance = calculateVariance(signals.keypress_timings.map((t) => t[0]));
    }

    const efficiency = this.mouse ? this.mouse.calculateEfficiency() : null;
    if (efficiency !== null) {
      signals.mouse_efficiency = efficiency;
    }

    return {
      ...signals,
      screen_info: signals.screen_info ? { ...signals.screen_info } : null,
      collection_errors: signals.collection_errors.slice(),
      keypress_timings: sampleArray(signals.keypress_timings, MAX_TIMING_SAMPLES),
      click_timings: sampleArray(signals.click_timings, MAX_TIMING_SAMPLES),
      move_timings: sampleArray(signals.move_timings, MAX_TIMING_SAMPLES),
      touch_timings: sampleArray(signals.touch_timings, MAX_TIMING_SAMPLES),
      modifier_keys: sampleArray(signals.modifier_keys, MAX_TIMING_SAMPLES),
      correction_keys: sampleArray(signals.correction_keys, MAX_TIMING_SAMPLES),
    };
  }

  private detachAll(): void {
    for (const tracker of this.trackers) {
      tracker.detach();
    }
    this.trackers = [];
    this.mouse = null;
  }

  private logError(method: string, message: string): void {
    if (this.signals.collection_errors.length < MAX_COLLECTION_ERRORS) {
      this.signals.collection_errors.push({ method, message, timestamp: Date.now() });
    }
  }
}
