/**
 * Standalone build: one script file for pages that do not use a bundler
 * (plain HTML, Laravel Blade, any server-rendered stack).
 *
 * It exposes `window.ActiveLayer` and, unless the script tag carries
 * `data-auto="false"`, attaches to every form that opted in.
 */
import * as api from './index';

type Globals = typeof api & { stop?: () => void };

// Read while the script is executing: it is null afterwards.
const script = typeof document !== 'undefined' ? document.currentScript : null;
const auto = !script || script.getAttribute('data-auto') !== 'false';

const scope = window as unknown as { ActiveLayer?: Partial<Globals> };
const globals: Partial<Globals> = Object.assign(scope.ActiveLayer || {}, api);
scope.ActiveLayer = globals;

function start(): void {
  if (!globals.stop) {
    globals.stop = api.autoAttach();
  }
}

if (auto) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
}
