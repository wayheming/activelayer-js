import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __ACTIVELAYER_NEXT_VERSION__: JSON.stringify('test'),
    __ACTIVELAYER_SIGNALS_VERSION__: JSON.stringify('test'),
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
