/**
 * Individual environment checks. Each one is defensive: a browser that lacks
 * an API or throws must never break the host page, so every check falls back
 * to a neutral value.
 */

type AnyRecord = Record<string, unknown>;

const win = (): AnyRecord => window as unknown as AnyRecord;

/** A 32-bit rolling hash over a sequence of numbers. */
function hash32(length: number, at: (i: number) => number, step = 1): number {
  let hash = 0;
  for (let i = 0; i < length; i += step) {
    hash = (hash << 5) - hash + at(i);
    hash = hash | 0;
  }
  return hash;
}

export function detectWebdriver(): boolean {
  return navigator.webdriver === true;
}

const HEADLESS_UA_PATTERNS = [
  /HeadlessChrome/i,
  /PhantomJS/i,
  /SlimerJS/i,
  /headless/i,
  /selenium/i,
  /webdriver/i,
  /puppeteer/i,
  /playwright/i,
  /cypress/i,
  /nodriver/i,
  /undetected/i,
  /bot/i,
  /crawl/i,
  /spider/i,
];

export function detectHeadlessUserAgent(): boolean {
  const ua = navigator.userAgent || '';
  return HEADLESS_UA_PATTERNS.some((pattern) => pattern.test(ua));
}

const SELENIUM_WINDOW_KEYS = [
  '_selenium',
  'callSelenium',
  'calledSelenium',
  '__webdriver_evaluate',
  '__webdriver_unwrapped',
  '__webdriver_script_fn',
  '__webdriver_script_function',
  '__webdriver_script_func',
  '__driver_evaluate',
  '__driver_unwrapped',
  '__fxdriver_evaluate',
  '__fxdriver_unwrapped',
  '_Selenium_IDE_Recorder',
  '$chrome_asyncScriptInfo',
];
const SELENIUM_DOCUMENT_KEYS = ['$cdc_asdjflasutopfhvcZLmcfl_', '$chrome_asyncScriptInfo'];

/** Name of the automation framework that left a global behind, or `null`. */
export function detectAutomationFramework(): string | null {
  const w = win();
  const doc = document as unknown as AnyRecord;
  const any = (target: AnyRecord, keys: string[]): boolean => keys.some((key) => !!target[key]);

  try {
    if (Object.keys(w).some((key) => key.startsWith('cdc_'))) {
      return 'chromedriver';
    }
  } catch (e) {
    // Enumerating window can throw in sandboxed frames.
  }

  try {
    if (any(w, SELENIUM_WINDOW_KEYS) || any(doc, SELENIUM_DOCUMENT_KEYS)) {
      return 'selenium';
    }
    if (any(w, ['__playwright', '__playwright_pages', '__pw_manual'])) {
      return 'playwright';
    }
    if (any(w, ['__puppeteer_evaluation_script__'])) {
      return 'puppeteer';
    }
    if (any(w, ['_phantom', 'callPhantom', '__phantomas'])) {
      return 'phantom';
    }
    if (any(w, ['__nightmare'])) {
      return 'nightmare';
    }
    if (any(w, ['Cypress'])) {
      return 'cypress';
    }
  } catch (e) {
    // Ignore: a throwing getter tells us nothing.
  }

  return null;
}

export function detectNoPlugins(): boolean {
  return !navigator.plugins || navigator.plugins.length === 0;
}

export function detectNoLanguages(): boolean {
  return !navigator.languages || navigator.languages.length === 0;
}

export function detectChromeRuntimeMissing(): boolean {
  const ua = navigator.userAgent || '';
  const isChrome = /Chrome/.test(ua) && !/Chromium|Edg/.test(ua);
  if (!isChrome) {
    return false;
  }

  const chrome = win().chrome as AnyRecord | undefined;
  if (!chrome) {
    return true;
  }
  return typeof chrome.loadTimes !== 'function' && typeof chrome.csi !== 'function';
}

export function detectSuspiciousScreen(): boolean {
  try {
    const { colorDepth, pixelDepth } = screen;
    if (colorDepth === 0 || colorDepth < 8) {
      return true;
    }
    if (pixelDepth === 0 || pixelDepth < 8) {
      return true;
    }
    return window.devicePixelRatio === 0;
  } catch (e) {
    return false;
  }
}

export function detectNoBatteryApi(): boolean {
  return typeof (navigator as unknown as AnyRecord).getBattery !== 'function';
}

export function detectNoConnectionApi(): boolean {
  return !(navigator as unknown as AnyRecord).connection;
}

export async function detectPermissionsInconsistent(): Promise<boolean> {
  if (!navigator.permissions) {
    return false;
  }
  try {
    const status = await navigator.permissions.query({ name: 'notifications' });
    return !['granted', 'denied', 'prompt'].includes(status.state);
  } catch (e) {
    return true;
  }
}

export function detectCdpStackTraceLeak(): boolean {
  try {
    let detected = false;
    const err = new Error();
    Object.defineProperty(err, 'stack', {
      configurable: false,
      enumerable: false,
      get() {
        detected = true;
        return '';
      },
    });
    // A debugger protocol client serialises the error and reads its stack.
    console.debug(err);
    return detected;
  } catch (e) {
    return false;
  }
}

export function detectCdpConsoleDebugLeak(): boolean {
  try {
    let accessCount = 0;
    const probe = {};
    Object.defineProperty(probe, 'id', {
      get() {
        accessCount++;
        return 'test';
      },
    });
    console.debug(probe);
    return accessCount > 1;
  } catch (e) {
    return false;
  }
}

export function detectNoOuterDimensions(): boolean {
  try {
    const { outerWidth, outerHeight } = window;
    if (typeof outerWidth !== 'number' || typeof outerHeight !== 'number') {
      return false;
    }
    return outerWidth === 0 || outerHeight === 0;
  } catch (e) {
    return false;
  }
}

export function detectInnerEqualsOuter(): boolean {
  try {
    const { outerWidth, outerHeight, innerWidth, innerHeight } = window;
    if (
      typeof outerWidth !== 'number' ||
      typeof outerHeight !== 'number' ||
      typeof innerWidth !== 'number' ||
      typeof innerHeight !== 'number'
    ) {
      return false;
    }
    if (outerWidth === 0 || outerHeight === 0) {
      return false;
    }
    return innerWidth === outerWidth && innerHeight === outerHeight;
  } catch (e) {
    return false;
  }
}

export function detectClientHintsHeadless(): boolean {
  try {
    const data = (navigator as unknown as AnyRecord).userAgentData as
      { brands?: Array<{ brand?: string }> } | undefined;
    if (!data || !data.brands) {
      return false;
    }
    return data.brands.some(
      (info) => !!info && !!info.brand && info.brand.toLowerCase().includes('headless'),
    );
  } catch (e) {
    return false;
  }
}

export interface CanvasResult {
  canvas_hash: string | null;
  canvas_suspicious: boolean;
}

const CANVAS_MIN_DATA_LENGTH = 100;

export function detectCanvas(): CanvasResult {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 50;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { canvas_hash: null, canvas_suspicious: true };
    }

    ctx.textBaseline = 'top';
    ctx.font = '14px Arial';
    ctx.fillStyle = '#f60';
    ctx.fillRect(125, 1, 62, 20);
    ctx.fillStyle = '#069';
    ctx.fillText('HeadlessTest', 2, 15);
    ctx.fillStyle = 'rgba(102, 204, 0, 0.7)';
    ctx.fillText('HeadlessTest', 4, 17);

    const dataUrl = canvas.toDataURL();

    return {
      canvas_hash: hash32(dataUrl.length, (i) => dataUrl.charCodeAt(i)).toString(16),
      canvas_suspicious: dataUrl.length < CANVAS_MIN_DATA_LENGTH,
    };
  } catch (e) {
    return { canvas_hash: null, canvas_suspicious: true };
  }
}

export interface AudioResult {
  audio_sample_rate: number | null;
  audio_suspicious: boolean;
}

const STANDARD_SAMPLE_RATES = [44100, 48000, 96000];

export function detectAudio(): AudioResult {
  let sampleRate: number | null = null;
  let context: AudioContext | null = null;

  try {
    const w = win();
    const AudioContextClass = (w.AudioContext || w.webkitAudioContext) as
      typeof AudioContext | undefined;
    if (AudioContextClass) {
      context = new AudioContextClass();
      sampleRate = context.sampleRate;
    }
  } catch (e) {
    sampleRate = null;
  } finally {
    if (context) {
      try {
        void Promise.resolve(context.close()).catch(() => {});
      } catch (e) {
        // Ignore close errors.
      }
    }
  }

  return {
    audio_sample_rate: sampleRate,
    audio_suspicious: sampleRate === null || !STANDARD_SAMPLE_RATES.includes(sampleRate),
  };
}

export interface FontResult {
  fonts_detected_count: number;
  fonts_suspicious: boolean;
}

const BASE_FONTS = ['monospace', 'sans-serif', 'serif'];
const TEST_FONTS = [
  'Arial',
  'Verdana',
  'Times New Roman',
  'Courier New',
  'Georgia',
  'Comic Sans MS',
  'Trebuchet MS',
  'Impact',
];
const FONT_TEST_STRING = 'mmmmmmmmmmlli';
const FONT_TEST_SIZE = '72px';
const MIN_FONTS = 3;

export function detectFonts(): FontResult {
  try {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) {
      return { fonts_detected_count: 0, fonts_suspicious: true };
    }

    const measure = (font: string): number => {
      context.font = `${FONT_TEST_SIZE} ${font}`;
      return context.measureText(FONT_TEST_STRING).width;
    };

    const baseWidths = BASE_FONTS.map(measure);
    // A font is installed when it renders differently from at least one fallback.
    const detected = TEST_FONTS.filter((font) =>
      BASE_FONTS.some((base, i) => measure(`'${font}', ${base}`) !== baseWidths[i]),
    ).length;

    return { fonts_detected_count: detected, fonts_suspicious: detected < MIN_FONTS };
  } catch (e) {
    return { fonts_detected_count: 0, fonts_suspicious: true };
  }
}

export function detectMediaDevicesAvailable(): boolean {
  try {
    const media = navigator.mediaDevices;
    if (!media) {
      return false;
    }
    return typeof media.enumerateDevices === 'function' || typeof media.getUserMedia === 'function';
  } catch (e) {
    return false;
  }
}

export function detectWebRtcAvailable(): boolean {
  let connection: RTCPeerConnection | null = null;
  try {
    const w = win();
    const PeerConnection = (w.RTCPeerConnection ||
      w.webkitRTCPeerConnection ||
      w.mozRTCPeerConnection) as typeof RTCPeerConnection | undefined;
    if (!PeerConnection) {
      return false;
    }
    connection = new PeerConnection();
    return true;
  } catch (e) {
    return false;
  } finally {
    if (connection) {
      try {
        connection.close();
      } catch (e) {
        // Ignore close errors.
      }
    }
  }
}

export interface WorkerResult {
  worker_ua_available: boolean;
  worker_ua_mismatch: boolean;
  worker_platform_mismatch: boolean;
}

const WORKER_UNAVAILABLE: WorkerResult = {
  worker_ua_available: false,
  worker_ua_mismatch: false,
  worker_platform_mismatch: false,
};
const WORKER_TIMEOUT_MS = 1000;
const WORKER_SOURCE =
  'self.onmessage=function(){self.postMessage({userAgent:navigator.userAgent,platform:navigator.platform});};';

/** Compares the user agent seen by the page with the one seen inside a Web Worker. */
export function detectWorkerUserAgent(): Promise<WorkerResult> {
  return new Promise((resolve) => {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') {
      resolve({ ...WORKER_UNAVAILABLE });
      return;
    }

    let worker: Worker | null = null;
    let blobUrl: string | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const finish = (result: WorkerResult): void => {
      if (timeout !== null) {
        clearTimeout(timeout);
        timeout = null;
      }
      try {
        if (worker) {
          worker.terminate();
        }
        if (blobUrl) {
          URL.revokeObjectURL(blobUrl);
        }
      } catch (e) {
        // Ignore cleanup errors.
      }
      resolve(result);
    };

    try {
      blobUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'application/javascript' }));
      worker = new Worker(blobUrl);
      timeout = setTimeout(() => finish({ ...WORKER_UNAVAILABLE }), WORKER_TIMEOUT_MS);

      worker.onmessage = (event: MessageEvent<{ userAgent: string; platform: string }>): void => {
        finish({
          worker_ua_available: true,
          worker_ua_mismatch: event.data.userAgent !== navigator.userAgent,
          worker_platform_mismatch: event.data.platform !== navigator.platform,
        });
      };
      // A Content-Security-Policy without `worker-src blob:` ends up here.
      worker.onerror = (event): void => {
        if (event && typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        finish({ ...WORKER_UNAVAILABLE });
      };
      worker.postMessage({});
    } catch (e) {
      finish({ ...WORKER_UNAVAILABLE });
    }
  });
}

export interface EmojiResult {
  emoji_rendered: boolean;
  emoji_os_mismatch: boolean;
  emoji_hash: string | null;
}

const EMOJI_SAMPLE = '\u{1F600}\u{1F3A8}\u{1F30D}';
const EMOJI_CANVAS_SIZE = 100;

export function detectEmoji(): EmojiResult {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = EMOJI_CANVAS_SIZE;
    canvas.height = EMOJI_CANVAS_SIZE;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { emoji_rendered: false, emoji_os_mismatch: false, emoji_hash: null };
    }

    ctx.font = '48px Arial';
    ctx.fillText(EMOJI_SAMPLE, 10, 50);

    const pixels = ctx.getImageData(0, 0, EMOJI_CANVAS_SIZE, EMOJI_CANVAS_SIZE).data;

    // A canvas whose pixels are all alike did not draw the emoji.
    let rendered = false;
    for (let i = 4; i < pixels.length; i += 4) {
      if (pixels[i] !== pixels[0]) {
        rendered = true;
        break;
      }
    }

    return {
      emoji_rendered: rendered,
      emoji_os_mismatch: !rendered,
      emoji_hash: hash32(pixels.length, (i) => pixels[i] as number, 100).toString(36),
    };
  } catch (e) {
    return { emoji_rendered: false, emoji_os_mismatch: false, emoji_hash: null };
  }
}

type GL = WebGLRenderingContext;

function createGl(width?: number, height?: number): GL | null {
  const canvas = document.createElement('canvas');
  if (width && height) {
    canvas.width = width;
    canvas.height = height;
  }
  return (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as GL | null;
}

/** Release a WebGL context: browsers cap how many may be alive at once. */
function loseContext(gl: GL | null): void {
  if (!gl) {
    return;
  }
  try {
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) {
      ext.loseContext();
    }
  } catch (e) {
    // Ignore errors while releasing the context.
  }
  try {
    const canvas = gl.canvas as HTMLCanvasElement | undefined;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  } catch (e) {
    // Ignore errors while releasing the canvas.
  }
}

/** Unmasked WebGL renderer string, `'unknown'` when masked, `null` without WebGL. */
export function getWebGlRenderer(): string | null {
  let gl: GL | null = null;
  try {
    gl = createGl();
    if (!gl) {
      return null;
    }
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (!info) {
      return 'unknown';
    }
    return gl.getParameter(info.UNMASKED_RENDERER_WEBGL) as string | null;
  } catch (e) {
    return null;
  } finally {
    loseContext(gl);
  }
}

const SOFTWARE_RENDERERS = [
  'swiftshader',
  'llvmpipe',
  'softpipe',
  'mesa',
  'software rasterizer',
  'virtualbox',
  'vmware',
];

export function detectWebGlAnomaly(renderer: string | null): boolean {
  if (!renderer) {
    return false;
  }
  const lower = renderer.toLowerCase();
  return SOFTWARE_RENDERERS.some((name) => lower.includes(name));
}

export interface WebGlRenderingResult {
  webgl_rendering_hash: string | null;
  webgl_rendering_noise: number | null;
  webgl_rendering_suspicious: boolean;
}

const WEBGL_UNAVAILABLE: WebGlRenderingResult = {
  webgl_rendering_hash: null,
  webgl_rendering_noise: null,
  webgl_rendering_suspicious: false,
};
const DISCRETE_GPU_PATTERN = /nvidia|geforce|rtx|gtx|radeon|rx\s/i;
const WEBGL_NOISE_LIMIT = 0.1;

/** Render a fixed scene and summarise the pixels that come back. */
export function detectWebGlRendering(renderer: string | null): WebGlRenderingResult {
  let gl: GL | null = null;
  try {
    gl = createGl(150, 150);
    if (!gl) {
      return { ...WEBGL_UNAVAILABLE };
    }

    const vertices = new Float32Array([
      -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1, -1, -1, -1, -1, 1, -1, 1, 1, -1, 1, -1, -1,
    ]);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const vertexShader = gl.createShader(gl.VERTEX_SHADER) as WebGLShader;
    gl.shaderSource(
      vertexShader,
      'attribute vec3 position;void main(){gl_Position=vec4(position*0.5,1.0);}',
    );
    gl.compileShader(vertexShader);

    const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER) as WebGLShader;
    gl.shaderSource(
      fragmentShader,
      'precision mediump float;void main(){gl_FragColor=vec4(0.2,0.5,0.8,1.0);}',
    );
    gl.compileShader(fragmentShader);

    const program = gl.createProgram() as WebGLProgram;
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.useProgram(program);

    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0);

    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
    gl.readPixels(
      0,
      0,
      gl.drawingBufferWidth,
      gl.drawingBufferHeight,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels,
    );

    // Share of neighbouring pixels whose red channel differs noticeably.
    let noisy = 0;
    for (let i = 0; i < pixels.length - 4; i += 4) {
      if (Math.abs((pixels[i] as number) - (pixels[i + 4] as number)) > 5) {
        noisy++;
      }
    }
    const noise = pixels.length > 0 ? noisy / (pixels.length / 4) : 0;

    gl.deleteBuffer(buffer);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    gl.deleteProgram(program);

    return {
      webgl_rendering_hash: hash32(
        Math.min(pixels.length, 1000),
        (i) => pixels[i] as number,
      ).toString(36),
      webgl_rendering_noise: parseFloat(noise.toFixed(4)),
      webgl_rendering_suspicious:
        DISCRETE_GPU_PATTERN.test(renderer || '') && noise > WEBGL_NOISE_LIMIT,
    };
  } catch (e) {
    return { ...WEBGL_UNAVAILABLE };
  } finally {
    loseContext(gl);
  }
}
