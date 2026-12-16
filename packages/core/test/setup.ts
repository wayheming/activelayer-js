import { afterEach, beforeEach, vi } from 'vitest';

// No test may reach the network: a call that is not mocked fails loudly.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('unexpected network call in a test'))),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});
