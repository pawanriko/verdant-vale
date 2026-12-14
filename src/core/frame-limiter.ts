/**
 * Phase-accumulator frame limiter.
 *
 * Render deadlines are NOT re-anchored to "now" after each frame (that quantises
 * a 90 FPS limit down to whole vsync counts — 60 FPS on a 120 Hz panel). Instead
 * elapsed time is accumulated as credit and one frame-interval is subtracted per
 * rendered frame, carrying the remainder. The resulting Bresenham pattern
 * averages the requested rate exactly (e.g. 3 renders per 4 ticks at 90/120).
 */
export class FrameLimiter {
  private limit: number;
  private creditMs = 0;

  constructor(limit = 0) {
    this.limit = limit > 0 ? limit : 0;
  }

  setLimit(limit: number): void {
    this.limit = limit > 0 ? limit : 0;
    if (this.limit > 0) {
      const interval = 1000 / this.limit;
      this.creditMs = Math.min(this.creditMs, interval / 2);
    } else this.creditMs = 0;
  }

  reset(): void {
    this.creditMs = 0;
  }

  /** Feed the real elapsed milliseconds since the last RAF tick. */
  shouldRender(elapsedMs: number): boolean {
    if (this.limit <= 0) {
      this.creditMs = 0;
      return true;
    }
    const interval = 1000 / this.limit;
    this.creditMs += Math.max(0, elapsedMs);
    if (this.creditMs < interval) return false;
    // Carry the phase remainder (capped at half an interval) so the average
    // rate stays exact under jitter, without a catch-up burst after a stall.
    const remainder = this.creditMs - interval;
    this.creditMs = Math.min(remainder, interval / 2);
    return true;
  }
}
