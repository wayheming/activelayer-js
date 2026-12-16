import { FIELD_CLASSES } from '../fields';
import type { BehavioralSignals } from '../types';
import { debounce } from './utils';

/** A tracker listens for one family of events and writes into the shared signals object. */
export interface Tracker {
  detach(): void;
}

type FirstInteraction = () => void;
type LogError = (method: string, message: string) => void;

const PASSIVE: AddEventListenerOptions = { passive: true };

const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'];
const CORRECTION_KEYS = [
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
];

/** True for the visible form controls a person can focus. */
function isFormControl(target: EventTarget | null): boolean {
  const el = target as HTMLInputElement | null;
  if (!el || !el.tagName) {
    return false;
  }
  const tag = el.tagName.toUpperCase();
  if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
    return false;
  }
  return !(tag === 'INPUT' && el.type === 'hidden');
}

/** Key press count, `[duration, interval]` timings, and correction and modifier indexes. */
export function trackKeypresses(
  form: HTMLFormElement,
  signals: BehavioralSignals,
  onFirstInteraction: FirstInteraction,
  maxSamples: number,
): Tracker {
  let lastKeyupTime: number | null = null;
  let keydowns: Record<string, number> = {};

  const onKeydown = (event: KeyboardEvent): void => {
    const now = Date.now();
    onFirstInteraction();

    if (MODIFIER_KEYS.includes(event.key)) {
      return;
    }
    // Key repeat fires keydown again; keep the time of the first one.
    if (keydowns[event.key] === undefined) {
      keydowns[event.key] = now;
    }
  };

  const onKeyup = (event: KeyboardEvent): void => {
    const now = Date.now();
    const key = event.key;

    if (MODIFIER_KEYS.includes(key)) {
      return;
    }

    let duration = 0;
    const keydownTime = keydowns[key];
    if (keydownTime !== undefined) {
      duration = now - keydownTime;
      delete keydowns[key];
    }

    const interval = lastKeyupTime !== null ? now - lastKeyupTime : 0;
    lastKeyupTime = now;

    signals.keypress_count++;
    const index = signals.keypress_count - 1;

    if (signals.keypress_timings.length < maxSamples) {
      signals.keypress_timings.push([duration, interval]);
    }
    if (CORRECTION_KEYS.includes(key) && signals.correction_keys.length < maxSamples) {
      signals.correction_keys.push(index);
    }
    if (
      (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) &&
      signals.modifier_keys.length < maxSamples
    ) {
      signals.modifier_keys.push(index);
    }
  };

  // Moving to another field restarts the interval measurement.
  const onFocusIn = (event: FocusEvent): void => {
    if (!isFormControl(event.target)) {
      return;
    }
    lastKeyupTime = null;
    keydowns = {};
  };

  form.addEventListener('keydown', onKeydown, false);
  form.addEventListener('keyup', onKeyup, false);
  form.addEventListener('focusin', onFocusIn, false);

  return {
    detach(): void {
      form.removeEventListener('keydown', onKeydown, false);
      form.removeEventListener('keyup', onKeyup, false);
      form.removeEventListener('focusin', onFocusIn, false);
    },
  };
}

export interface MouseTracker extends Tracker {
  /** Straight-line distance divided by travelled distance, or `null` without enough data. */
  calculateEfficiency(): number | null;
}

const MOUSE_THROTTLE_MS = 50;
const MAX_PATH_POINTS = 500;
const MAX_CLICK_TIMINGS = 200;
const MAX_MOVE_TIMINGS = 500;

/** Click timings, mouse move timings and the pointer path inside the form. */
export function trackMouse(
  form: HTMLFormElement,
  signals: BehavioralSignals,
  onFirstInteraction: FirstInteraction,
): MouseTracker {
  let lastMoveTime: number | null = null;
  let lastPosition: { x: number; y: number } | null = null;
  let lastClickTime: number | null = null;
  let mousedownTime: number | null = null;
  let lastThrottled = 0;
  const path: Array<{ x: number; y: number }> = [];

  const onMousedown = (): void => {
    mousedownTime = Date.now();
    onFirstInteraction();
  };

  const onMouseup = (): void => {
    const now = Date.now();
    if (mousedownTime === null) {
      return;
    }

    const duration = now - mousedownTime;
    const interval = lastClickTime !== null ? now - lastClickTime : 0;

    if (signals.click_timings.length < MAX_CLICK_TIMINGS) {
      signals.click_timings.push([duration, interval]);
    }
    signals.click_count++;
    lastClickTime = now;
    mousedownTime = null;
  };

  const onMousemove = (event: MouseEvent): void => {
    const now = Date.now();
    if (now - lastThrottled < MOUSE_THROTTLE_MS) {
      return;
    }
    lastThrottled = now;
    onFirstInteraction();

    const position = { x: event.clientX, y: event.clientY };
    signals.move_count++;

    // The first move has nothing to be measured against.
    if (
      lastMoveTime !== null &&
      lastPosition !== null &&
      signals.move_timings.length < MAX_MOVE_TIMINGS
    ) {
      const distance = Math.hypot(position.x - lastPosition.x, position.y - lastPosition.y);
      signals.move_timings.push([Math.round(now - lastMoveTime), Math.round(distance * 10) / 10]);
    }

    if (path.length < MAX_PATH_POINTS) {
      path.push(position);
    }

    lastMoveTime = now;
    lastPosition = position;
  };

  form.addEventListener('mousedown', onMousedown, PASSIVE);
  form.addEventListener('mouseup', onMouseup, PASSIVE);
  form.addEventListener('mousemove', onMousemove, PASSIVE);

  return {
    calculateEfficiency(): number | null {
      const first = path[0];
      const last = path[path.length - 1];
      if (path.length < 2 || !first || !last) {
        return null;
      }

      const straight = Math.hypot(last.x - first.x, last.y - first.y);
      if (straight === 0) {
        return null;
      }

      let travelled = 0;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1] as { x: number; y: number };
        const b = path[i] as { x: number; y: number };
        travelled += Math.hypot(b.x - a.x, b.y - a.y);
      }

      return Math.round((straight / travelled) * 1000) / 1000;
    },
    detach(): void {
      form.removeEventListener('mousedown', onMousedown, PASSIVE);
      form.removeEventListener('mouseup', onMouseup, PASSIVE);
      form.removeEventListener('mousemove', onMousemove, PASSIVE);
    },
  };
}

const TOUCH_THROTTLE_MS = 50;
const MAX_TOUCH_TIMINGS = 200;

/** Touch count, `[duration, interval]` timings and touch move count inside the form. */
export function trackTouch(
  form: HTMLFormElement,
  signals: BehavioralSignals,
  onFirstInteraction: FirstInteraction,
): Tracker {
  let lastTouchTime: number | null = null;
  let touchStartTime: number | null = null;
  let lastThrottled = 0;

  const onTouchstart = (): void => {
    touchStartTime = Date.now();
    onFirstInteraction();
  };

  const onTouchend = (): void => {
    const now = Date.now();
    if (touchStartTime === null) {
      return;
    }

    const duration = now - touchStartTime;
    const interval = lastTouchTime !== null ? now - lastTouchTime : 0;

    if (signals.touch_timings.length < MAX_TOUCH_TIMINGS) {
      signals.touch_timings.push([duration, interval]);
    }
    signals.touch_count++;
    lastTouchTime = now;
    touchStartTime = null;
  };

  const onTouchmove = (): void => {
    const now = Date.now();
    if (now - lastThrottled < TOUCH_THROTTLE_MS) {
      return;
    }
    lastThrottled = now;
    signals.touchmove_count++;
  };

  form.addEventListener('touchstart', onTouchstart, PASSIVE);
  form.addEventListener('touchend', onTouchend, PASSIVE);
  form.addEventListener('touchmove', onTouchmove, PASSIVE);

  return {
    detach(): void {
      form.removeEventListener('touchstart', onTouchstart, PASSIVE);
      form.removeEventListener('touchend', onTouchend, PASSIVE);
      form.removeEventListener('touchmove', onTouchmove, PASSIVE);
    },
  };
}

const SCROLL_THROTTLE_MS = 50;
const SCROLL_SESSION_GAP_MS = 150;

/** Counts scroll sessions: a burst of scroll events counts once. */
export function trackScroll(
  signals: BehavioralSignals,
  onFirstInteraction: FirstInteraction,
): Tracker {
  let lastThrottled = 0;
  let sessionTimeout: ReturnType<typeof setTimeout> | null = null;

  const onScroll = (): void => {
    const now = Date.now();
    if (now - lastThrottled < SCROLL_THROTTLE_MS) {
      return;
    }
    lastThrottled = now;
    onFirstInteraction();

    if (sessionTimeout !== null) {
      clearTimeout(sessionTimeout);
    }
    sessionTimeout = setTimeout(() => {
      sessionTimeout = null;
      signals.scroll_count++;
    }, SCROLL_SESSION_GAP_MS);
  };

  document.addEventListener('scroll', onScroll, PASSIVE);

  return {
    detach(): void {
      document.removeEventListener('scroll', onScroll, PASSIVE);
      if (sessionTimeout !== null) {
        clearTimeout(sessionTimeout);
        sessionTimeout = null;
      }
    },
  };
}

/** Counts focus moves between the form's visible controls. */
export function trackFocus(
  form: HTMLFormElement,
  signals: BehavioralSignals,
  onFirstInteraction: FirstInteraction,
): Tracker {
  const onFocusIn = (event: FocusEvent): void => {
    if (!isFormControl(event.target)) {
      return;
    }
    signals.focus_count++;
    onFirstInteraction();
  };

  // focusin bubbles, focus does not.
  form.addEventListener('focusin', onFocusIn, false);

  return {
    detach(): void {
      form.removeEventListener('focusin', onFocusIn, false);
    },
  };
}

/** Counts clicks outside the form and text selections on the page. */
export function trackPageInteraction(
  form: HTMLFormElement,
  signals: BehavioralSignals,
  onFirstInteraction: FirstInteraction,
  logError: LogError,
): Tracker {
  const onPageClick = (event: MouseEvent): void => {
    if (!form.contains(event.target as Node | null)) {
      signals.page_click_count++;
      onFirstInteraction();
    }
  };

  const onSelection = debounce((): void => {
    try {
      const selection = window.getSelection();
      // A caret placement is an empty selection; only count selected text.
      if (selection && selection.toString().length > 0) {
        signals.text_selection_count++;
        onFirstInteraction();
      }
    } catch (e) {
      logError('selection', 'Failed to track selection: ' + (e as Error).message);
    }
  }, 200);

  document.addEventListener('click', onPageClick, false);
  document.addEventListener('selectionchange', onSelection);

  return {
    detach(): void {
      document.removeEventListener('click', onPageClick, false);
      document.removeEventListener('selectionchange', onSelection);
      onSelection.cancel();
    },
  };
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
}

/** Reads the static device facts: screen, timezone, touch support, hardware and connection. */
export function collectDeviceInfo(signals: BehavioralSignals, logError: LogError): void {
  const nav = navigator as Navigator & {
    msMaxTouchPoints?: number;
    deviceMemory?: number;
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };

  try {
    signals.screen_info = {
      width: window.screen.width,
      height: window.screen.height,
      availWidth: window.screen.availWidth,
      availHeight: window.screen.availHeight,
      colorDepth: window.screen.colorDepth,
      pixelRatio: window.devicePixelRatio || 1,
    };
  } catch (e) {
    logError('screen_info', 'Failed to get screen info');
  }

  try {
    signals.timezone = new Date().getTimezoneOffset();
  } catch (e) {
    logError('timezone', 'Failed to get timezone');
  }

  try {
    signals.has_touch =
      'ontouchstart' in window || nav.maxTouchPoints > 0 || (nav.msMaxTouchPoints ?? 0) > 0;
  } catch (e) {
    signals.has_touch = false;
  }

  try {
    signals.hardware_concurrency = nav.hardwareConcurrency || null;
  } catch (e) {
    signals.hardware_concurrency = null;
  }

  try {
    signals.device_memory = nav.deviceMemory || null;
  } catch (e) {
    signals.device_memory = null;
  }

  try {
    const connection = nav.connection || nav.mozConnection || nav.webkitConnection;
    if (connection && connection.effectiveType) {
      signals.connection_type = connection.effectiveType;
      signals.connection_downlink = connection.downlink || null;
      signals.connection_rtt = connection.rtt || null;
    }
  } catch (e) {
    signals.connection_type = null;
    signals.connection_downlink = null;
    signals.connection_rtt = null;
  }
}

/** Watches the honeypot field: people never see it, so any focus or input is recorded. */
export function trackHoneypot(form: HTMLFormElement, signals: BehavioralSignals): Tracker {
  const field = form.querySelector<HTMLInputElement>('.' + FIELD_CLASSES.honeypot);
  if (!field) {
    return { detach(): void {} };
  }

  const onFocus = (): void => {
    signals.honeypot_focused = true;
    signals.honeypot_focus_time = Date.now();
  };

  const onInput = (): void => {
    signals.honeypot_filled = true;
    signals.honeypot_value = field.value;
    signals.honeypot_input_time = Date.now();
  };

  field.addEventListener('focus', onFocus, false);
  field.addEventListener('input', onInput, false);

  // A value that is already there was filled in before the collector started.
  if (field.value) {
    signals.honeypot_filled = true;
    signals.honeypot_value = field.value;
    signals.honeypot_prefilled = true;
  }

  return {
    detach(): void {
      field.removeEventListener('focus', onFocus, false);
      field.removeEventListener('input', onInput, false);
    },
  };
}
