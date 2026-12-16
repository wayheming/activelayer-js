/** Delay a call until `delay` ms have passed without another call. */
export function debounce<A extends unknown[]>(
  fn: (...args: A) => void,
  delay: number,
): ((...args: A) => void) & { cancel(): void } {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  const debounced = (...args: A): void => {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
    timeoutId = setTimeout(() => {
      timeoutId = null;
      fn(...args);
    }, delay);
  };

  debounced.cancel = (): void => {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  };

  return debounced;
}

/** Population variance rounded to two decimals, or `null` with fewer than two values. */
export function calculateVariance(values: number[]): number | null {
  if (!Array.isArray(values) || values.length < 2) {
    return null;
  }

  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / n;

  return Math.round(variance * 100) / 100;
}

/**
 * Cap an array at `limit` samples, keeping the first, the last and evenly
 * spaced samples in between.
 */
export function sampleArray<T>(array: readonly T[], limit = 100): T[] {
  if (!Array.isArray(array) || array.length === 0) {
    return [];
  }
  if (array.length <= limit) {
    return array.slice();
  }
  if (limit <= 1) {
    return array.slice(0, Math.max(limit, 0));
  }

  const result: T[] = [];
  const step = (array.length - 1) / (limit - 1);
  for (let i = 0; i < limit; i++) {
    result.push(array[Math.round(i * step)] as T);
  }
  return result;
}
