/** Bounded frame-time sample; excludes tab suspension and startup. */
export class FrameStats {
  private samples: number[] = [];
  private cursor = 0;

  record(milliseconds: number): void {
    if (document.hidden || milliseconds <= 0 || milliseconds > 250) return;
    this.samples[this.cursor] = milliseconds;
    this.cursor = (this.cursor + 1) % 300;
  }

  reset(): void { this.samples = []; this.cursor = 0; }

  report(): { samples: number; medianMs: number; p95Ms: number } {
    const sorted = [...this.samples].sort((a, b) => a - b);
    return {
      samples: sorted.length,
      medianMs: sorted[Math.floor(sorted.length * 0.5)] ?? 0,
      p95Ms: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0,
    };
  }
}
