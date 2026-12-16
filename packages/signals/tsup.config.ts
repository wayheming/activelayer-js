import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsup';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};
const define = { __ACTIVELAYER_SIGNALS_VERSION__: JSON.stringify(pkg.version) };
const banner = `/*! @activelayer/signals v${pkg.version} | MIT License | https://activelayer.com */`;

export default defineConfig([
  {
    entry: { index: 'src/index.ts', fields: 'src/fields.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    target: 'es2019',
    platform: 'browser',
    sourcemap: true,
    define,
  },
  // Readable standalone file.
  {
    entry: { 'activelayer-signals': 'src/standalone.ts' },
    format: ['iife'],
    target: 'es2017',
    platform: 'browser',
    minify: false,
    outExtension: () => ({ js: '.js' }),
    banner: { js: banner },
    define,
  },
  // Minified standalone file: this is the one to embed or vendor.
  {
    entry: { 'activelayer-signals.min': 'src/standalone.ts' },
    format: ['iife'],
    target: 'es2017',
    platform: 'browser',
    minify: true,
    sourcemap: true,
    outExtension: () => ({ js: '.js' }),
    banner: { js: banner },
    define,
  },
]);
