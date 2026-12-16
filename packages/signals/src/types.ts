/** A `[duration, interval]` or `[interval, distance]` timing sample. */
export type TimingPair = [number, number];

export interface ScreenInfo {
  width: number;
  height: number;
  availWidth: number;
  availHeight: number;
  colorDepth: number;
  pixelRatio: number;
}

export interface CollectionError {
  method: string;
  message: string;
  timestamp: number;
}

/** Behavioral signals collected while a person fills in a form. */
export interface BehavioralSignals {
  /** Timestamp (ms) of the first interaction. */
  input_begin: number | null;
  /** Timestamp (ms) at which the signals were serialised for submission. */
  form_submit: number | null;

  keypress_count: number;
  /** `[duration, interval]` per key press. */
  keypress_timings: TimingPair[];
  /** Indexes of key presses made with a modifier held. */
  modifier_keys: number[];
  /** Indexes of correction and navigation key presses. */
  correction_keys: number[];
  keystroke_variance: number | null;

  click_count: number;
  /** `[duration, interval]` per click. */
  click_timings: TimingPair[];

  move_count: number;
  /** `[interval, distance]` per sampled mouse move. */
  move_timings: TimingPair[];
  mouse_efficiency: number | null;

  touch_count: number;
  /** `[duration, interval]` per touch. */
  touch_timings: TimingPair[];
  touchmove_count: number;

  scroll_count: number;
  focus_count: number;
  page_click_count: number;
  text_selection_count: number;

  screen_info: ScreenInfo | null;
  timezone: number | null;
  has_touch: boolean;
  hardware_concurrency: number | null;
  device_memory: number | null;
  connection_type: string | null;
  connection_downlink: number | null;
  connection_rtt: number | null;

  collection_errors: CollectionError[];

  honeypot_filled: boolean;
  honeypot_value: string | null;
  honeypot_prefilled: boolean;
  honeypot_focused: boolean;
  honeypot_focus_time: number | null;
  honeypot_input_time: number | null;
}

/** Environment signals describing the browser the form was rendered in. */
export interface EnvironmentSignals {
  webdriver: boolean;
  automation_framework: string | null;
  headless_ua: boolean;
  no_plugins: boolean;
  no_languages: boolean;
  chrome_runtime_missing: boolean;
  webgl_anomaly: boolean;
  permissions_inconsistent: boolean;
  cdp_stack_trace_leak: boolean;
  cdp_console_debug_leak: boolean;
  no_outer_dimensions: boolean;
  inner_equals_outer: boolean;
  client_hints_headless: boolean;
  canvas_hash: string | null;
  canvas_suspicious: boolean;
  audio_sample_rate: number | null;
  audio_suspicious: boolean;
  fonts_detected_count: number;
  fonts_suspicious: boolean;
  media_devices_available: boolean;
  webrtc_available: boolean;
  screen_suspicious: boolean;
  no_battery_api: boolean;
  no_connection_api: boolean;
  worker_ua_available: boolean;
  worker_ua_mismatch: boolean;
  worker_platform_mismatch: boolean;
  emoji_rendered: boolean;
  emoji_os_mismatch: boolean;
  emoji_hash: string | null;
  webgl_rendering_hash: string | null;
  webgl_rendering_noise: number | null;
  webgl_rendering_suspicious: boolean;
  /** Timestamp (ms) at which the environment was inspected. */
  check_timestamp: number;
}
