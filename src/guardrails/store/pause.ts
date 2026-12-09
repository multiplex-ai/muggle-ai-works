/**
 * Block the thread for `durationMs`.
 *
 * Synchronous by necessity: the hooks that call it run as one-shot CLI invocations with no event loop to yield to,
 * so a wait cannot be a promise.
 */
export function pauseThread(durationMs: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, durationMs);
}
