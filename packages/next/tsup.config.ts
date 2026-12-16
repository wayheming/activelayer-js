import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsup';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};
const define = { __ACTIVELAYER_NEXT_VERSION__: JSON.stringify(pkg.version) };

export default defineConfig([
  // Server entry: Server Actions and Route Handlers.
  {
    entry: { index: 'src/index.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    target: 'es2020',
    platform: 'neutral',
    sourcemap: true,
    external: ['next', 'next/headers', 'react', 'zod'],
    define,
  },
  // Client entry: the signals component. The directive must be the first statement.
  {
    entry: { client: 'src/client.tsx' },
    format: ['esm', 'cjs'],
    dts: true,
    target: 'es2019',
    platform: 'browser',
    sourcemap: true,
    external: ['next', 'react', 'react/jsx-runtime'],
    banner: { js: "'use client';" },
    define,
  },
]);
