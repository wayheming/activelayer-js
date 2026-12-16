import type { EnvironmentSignals } from '../types';
import * as d from './detectors';

/** Run a check and fall back to a neutral value if it throws. */
function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (e) {
    return fallback;
  }
}

/**
 * Inspects the browser environment once and caches the result. The checks are
 * read-only: nothing is stored on the device and no network request is made.
 */
export class EnvironmentDetector {
  private cached: EnvironmentSignals | null = null;
  private pending: Promise<EnvironmentSignals> | null = null;

  /** The last result, or `null` while the first detection is still running. */
  get result(): EnvironmentSignals | null {
    return this.cached;
  }

  /** Run every check, or return the cached result. */
  detect(): Promise<EnvironmentSignals> {
    return this.cached ? Promise.resolve(this.cached) : this.refresh();
  }

  /**
   * Run every check again. The previous result stays available through
   * {@link result} until the new one is in.
   */
  refresh(): Promise<EnvironmentSignals> {
    if (!this.pending) {
      this.pending = this.run().then(
        (signals) => {
          this.cached = signals;
          this.pending = null;
          return signals;
        },
        (error: unknown) => {
          this.pending = null;
          throw error;
        },
      );
    }
    return this.pending;
  }

  /** Forget the cached result so the next {@link detect} inspects the browser again. */
  clearCache(): void {
    this.cached = null;
  }

  private async run(): Promise<EnvironmentSignals> {
    const renderer = safe(d.getWebGlRenderer, null);
    const canvas = safe(d.detectCanvas, { canvas_hash: null, canvas_suspicious: true });
    const audio = safe(d.detectAudio, { audio_sample_rate: null, audio_suspicious: true });
    const fonts = safe(d.detectFonts, { fonts_detected_count: 0, fonts_suspicious: true });
    const emoji = safe(d.detectEmoji, {
      emoji_rendered: false,
      emoji_os_mismatch: false,
      emoji_hash: null,
    });
    const rendering = safe(() => d.detectWebGlRendering(renderer), {
      webgl_rendering_hash: null,
      webgl_rendering_noise: null,
      webgl_rendering_suspicious: false,
    });

    const [permissionsInconsistent, worker] = await Promise.all([
      d.detectPermissionsInconsistent().catch(() => false),
      d.detectWorkerUserAgent().catch(() => ({
        worker_ua_available: false,
        worker_ua_mismatch: false,
        worker_platform_mismatch: false,
      })),
    ]);

    return {
      webdriver: safe(d.detectWebdriver, false),
      automation_framework: safe(d.detectAutomationFramework, null),
      headless_ua: safe(d.detectHeadlessUserAgent, false),

      no_plugins: safe(d.detectNoPlugins, false),
      no_languages: safe(d.detectNoLanguages, false),
      chrome_runtime_missing: safe(d.detectChromeRuntimeMissing, false),
      webgl_anomaly: safe(() => d.detectWebGlAnomaly(renderer), false),

      permissions_inconsistent: permissionsInconsistent,

      cdp_stack_trace_leak: safe(d.detectCdpStackTraceLeak, false),
      cdp_console_debug_leak: safe(d.detectCdpConsoleDebugLeak, false),

      no_outer_dimensions: safe(d.detectNoOuterDimensions, false),
      inner_equals_outer: safe(d.detectInnerEqualsOuter, false),

      client_hints_headless: safe(d.detectClientHintsHeadless, false),

      canvas_hash: canvas.canvas_hash,
      canvas_suspicious: canvas.canvas_suspicious,

      audio_sample_rate: audio.audio_sample_rate,
      audio_suspicious: audio.audio_suspicious,

      fonts_detected_count: fonts.fonts_detected_count,
      fonts_suspicious: fonts.fonts_suspicious,

      media_devices_available: safe(d.detectMediaDevicesAvailable, false),
      webrtc_available: safe(d.detectWebRtcAvailable, false),

      screen_suspicious: safe(d.detectSuspiciousScreen, false),
      no_battery_api: safe(d.detectNoBatteryApi, false),
      no_connection_api: safe(d.detectNoConnectionApi, false),

      worker_ua_available: worker.worker_ua_available,
      worker_ua_mismatch: worker.worker_ua_mismatch,
      worker_platform_mismatch: worker.worker_platform_mismatch,

      emoji_rendered: emoji.emoji_rendered,
      emoji_os_mismatch: emoji.emoji_os_mismatch,
      emoji_hash: emoji.emoji_hash,

      webgl_rendering_hash: rendering.webgl_rendering_hash,
      webgl_rendering_noise: rendering.webgl_rendering_noise,
      webgl_rendering_suspicious: rendering.webgl_rendering_suspicious,

      check_timestamp: Date.now(),
    };
  }
}
