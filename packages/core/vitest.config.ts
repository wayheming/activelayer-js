import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __ACTIVELAYER_CORE_VERSION__: JSON.stringify('test') },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
  },
});
