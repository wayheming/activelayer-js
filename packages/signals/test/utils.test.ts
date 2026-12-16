import { describe, expect, it } from 'vitest';
import { calculateVariance, debounce, sampleArray } from '../src/behavioral/utils';

describe('sampleArray', () => {
  it('returns a copy when the array fits', () => {
    const input = [1, 2, 3];
    const out = sampleArray(input, 5);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });

  it('caps the array and keeps the first and last samples', () => {
    const input = Array.from({ length: 1000 }, (_, i) => i);
    const out = sampleArray(input, 100);
    expect(out).toHaveLength(100);
    expect(out[0]).toBe(0);
    expect(out[99]).toBe(999);
    expect([...out].sort((a, b) => a - b)).toEqual(out);
  });

  it('handles empty and invalid input', () => {
    expect(sampleArray([], 10)).toEqual([]);
    expect(sampleArray(null as unknown as number[], 10)).toEqual([]);
    expect(sampleArray([1, 2, 3], 1)).toEqual([1]);
  });
});

describe('calculateVariance', () => {
  it('needs at least two values', () => {
    expect(calculateVariance([])).toBeNull();
    expect(calculateVariance([5])).toBeNull();
  });

  it('computes the population variance rounded to two decimals', () => {
    expect(calculateVariance([2, 4, 4, 4, 5, 5, 7, 9])).toBe(4);
    expect(calculateVariance([1, 2])).toBe(0.25);
    expect(calculateVariance([1, 2, 4])).toBe(1.56);
  });
});

describe('debounce', () => {
  it('runs once after the calls stop, and can be cancelled', async () => {
    let calls = 0;
    const fn = debounce(() => {
      calls++;
    }, 10);
    fn();
    fn();
    fn();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls).toBe(1);

    fn();
    fn.cancel();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls).toBe(1);
  });
});
