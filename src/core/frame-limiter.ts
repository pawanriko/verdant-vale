/**
 * Deadline-scheduler frame limiter.
 *
 * Render deadlines live on a fixed phase grid (every 1000/limit ms) in
 * accumulated-time space; a RAF tick renders when it crosses the next
 * deadline. Because deadlines are never re-anchored to "now" on steady
 * ticks, the Bresenham pattern averages the requested rate EXACTLY at every
 * panel/limit ratio (120 on 144 Hz -> 120.0, 144 on 165 Hz -> 144.0).
 *
 * The previous phase-credit accumulator capped the carried remainder at
 * half an interval, silently discarding credit whenever the remainder
 * exceeded half — which systematically under-rendered (120@144 -> 108,
 * 144@165 -> 132). The deadline grid carries the full phase instead.
 *
 * After a stall (or whenever the grid falls more than one interval behind,
 * e.g. a limit above the panel rate), the next deadline is re-anchored half
 * an interval ahead: one frame renders immediately, then the requested
 * spacing resumes with no catch-up burst.
 */
export class FrameLimiter {
  private limit: number;
  private timeMs = 0;
  private nextAtMs = 0;

  constructor(limit = 0) {
    this.limit = limit > 0 ? limit : 0;
  }

  setLimit(limit: number): void {
    this.limit = limit > 0 ? limit : 0;
    if (this.limit > 0) {
      const interval = 1000 / this.limit;
      this.nextAtMs = Math.min(this.nextAtMs, this.timeMs + interval);
    }
  }

  reset(): void {
    this.timeMs = 0;
    this.nextAtMs = 0;
  }

  /** Feed the real elapsed milliseconds since the last RAF tick. */
  shouldRender(elapsedMs: number): boolean {
    if (this.limit <= 0) return true;
    const interval = 1000 / this.limit;
    this.timeMs += Math.max(0, elapsedMs);
    if (this.timeMs < this.nextAtMs) return false;
    this.nextAtMs += interval;
    if (this.nextAtMs < this.timeMs - interval) {
      // Stalled (or limit above panel rate): drop the backlog, resume half
      // an interval from now — never a burst of catch-up frames.
      this.nextAtMs = this.timeMs + interval * 0.5;
    }
    return true;
  }
}
