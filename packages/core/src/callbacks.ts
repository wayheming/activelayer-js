/**
 * Call a callback the integrator supplied for logging, without letting it
 * change the outcome: a synchronous throw is swallowed, and so is the
 * rejection of a promise it returns (an `async` callback).
 */
export function callSafely<Args extends unknown[]>(
  callback: ((...args: Args) => unknown) | null | undefined,
  ...args: Args
): void {
  if (typeof callback !== 'function') {
    return;
  }
  try {
    const returned = callback(...args);
    if (
      returned !== null &&
      (typeof returned === 'object' || typeof returned === 'function') &&
      typeof (returned as { then?: unknown }).then === 'function'
    ) {
      (returned as PromiseLike<unknown>).then(undefined, () => {
        // An unhandled rejection would crash a Node.js process.
      });
    }
  } catch {
    // A logging callback must never change the outcome of a check.
  }
}
