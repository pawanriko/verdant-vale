import type { JourneyEvent } from '../tasks/journey.ts';
/** Original procedural tones and filtered wind; no downloaded music or credentials. */
export class Soundscape {
  private context?: AudioContext;
  private master?: GainNode;
  private music?: GainNode;
  private effects?: GainNode;
  private wind?: GainNode;
  private ambient?: GainNode;
  private nextNote = 0;
  private note = 0;
  volume = .55;
  musicVolume = .3;
  effectsVolume = .4;
  windVolume = 1;
  musicIntensity = 1;
  chapter = 0;
  muted = false;
  musicEnabled = true;
  private noiseBuffer?: AudioBuffer;
  private paused = false;
  private ambientLoops = new Map<string, { source: AudioBufferSourceNode; gain: GainNode }>();

  constructor() {
    const unlock = () => { void this.start(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => {
      if (!this.context) return;
      if (document.hidden) void this.context.suspend();
      else void this.context.resume().catch(() => {});
    });
  }
  get state(): string { return this.context?.state ?? 'waiting-for-gesture'; }
  private async start(): Promise<void> {
    if (!this.context) {
      try {
        this.context = new AudioContext();
        const ctx = this.context;
        this.master = ctx.createGain();
        this.master.gain.value = 0;
        this.master.connect(ctx.destination);
        this.music = ctx.createGain();
        this.music.gain.value = .3;
        this.music.connect(this.master);
        this.effects = ctx.createGain();
        this.effects.gain.value = .4;
        this.effects.connect(this.master);
        this.wind = ctx.createGain();
        this.wind.gain.value = .025;
        this.wind.connect(this.master);
        this.ambient = ctx.createGain();
        this.ambient.gain.value = .35;
        this.ambient.connect(this.master);
        const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
        this.noiseBuffer = buffer;
        const data = buffer.getChannelData(0);
        let seed = 919, previous = 0;
        for (let i = 0; i < data.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          previous = previous * .97 + (seed / 4294967296 * 2 - 1) * .03;
          data[i] = previous * 3;
        }
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1100;
        source.connect(filter).connect(this.wind);
        source.start();
        this.nextNote = ctx.currentTime;
      } catch { return; }
    }
    if (this.context.state === 'suspended' && !document.hidden) await this.context.resume().catch(() => {});
  }
  update(speed: number, flying: boolean, nearWater: boolean, paused = false, rainIntensity = 0): void {
    this.paused = paused;
    const ctx = this.context;
    if (!ctx || !this.master || !this.wind || !this.music || !this.effects) return;
    this.master.gain.setTargetAtTime(this.muted || this.paused ? 0 : this.volume * this.volume, ctx.currentTime, .08);
    const intensity = Math.min(1.6, Math.max(0.3, this.musicIntensity));
    this.music.gain.setTargetAtTime(this.musicEnabled ? this.musicVolume * (0.55 + 0.45 * intensity) : 0, ctx.currentTime, .15);
    this.effects.gain.setTargetAtTime(this.effectsVolume, ctx.currentTime, .1);
    this.wind.gain.setTargetAtTime(
      (0.025 + (nearWater ? 0.05 : 0) + rainIntensity * 0.09 + (flying ? Math.min(speed / 80, 0.14) : 0)) * this.windVolume,
      ctx.currentTime, .5,
    );
    if (ctx.state !== 'running' || paused || this.nextNote > ctx.currentTime) return;
    // An original slow pentatonic sequence; no reference melody.
    const notes = [
      [196, 293.66, 246.94, 392, 329.63, 246.94, 293.66, 220],
      [220, 329.63, 440, 554.37, 493.88, 440, 329.63, 277.18],
      [146.83, 220, 261.63, 174.61, 293.66, 220, 196, 146.83],
      [293.66, 440, 659.26, 554.37, 440, 493.88, 329.63, 440],
      [392, 587.33, 783.99, 659.26, 493.88, 587.33, 440, 293.66],
    ][this.chapter];
    this.tone(notes[this.note++ % notes.length], 4.8, .11, this.music, 'sine');
    if (this.note % 4 === 0) this.tone(notes[0]/2, 6.5, .09, this.music, 'sine');
    this.nextNote = ctx.currentTime + 2.4;
  }
  creak(): void {
    const ctx=this.context;
    if (!ctx || !this.effects || this.muted) return;
    const hinge=ctx.createOscillator(), gain=ctx.createGain();
    hinge.type='triangle';
    const t=ctx.currentTime;
    hinge.frequency.setValueAtTime(153,t);
    gain.gain.setValueAtTime(.001,t);
    for(let i=1;i<=12;i++) {
      hinge.frequency.linearRampToValueAtTime(150+i*8+24*Math.sin(i*1.4),t+i*.056);
      gain.gain.linearRampToValueAtTime(i%2?.085:.012,t+i*.056);
    }
    gain.gain.exponentialRampToValueAtTime(.0001,t+.87);
    hinge.connect(gain).connect(this.effects);
    hinge.start(); hinge.stop(t+.9);
    hinge.onended=()=>{hinge.disconnect();gain.disconnect()};
  }
  playThunder(): void {
    const ctx = this.context;
    if (!ctx || !this.effects || !this.noiseBuffer || ctx.state !== 'running' || this.muted) return;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = 0.35;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(70, ctx.currentTime + 1.6);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.65, ctx.currentTime + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.9);
    source.connect(filter).connect(gain).connect(this.effects);
    source.start();
    source.stop(ctx.currentTime + 2);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
  }

  playFootstep(surface: 'grass' | 'rock' | 'snow' | 'water'): void {
    const ctx = this.context;
    if (!ctx || !this.effects || !this.noiseBuffer || ctx.state !== 'running' || this.muted) return;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const profile = {
      grass: { rate: 0.8, freq: 700, gain: 0.16 },
      rock: { rate: 1.4, freq: 1900, gain: 0.13 },
      snow: { rate: 0.5, freq: 420, gain: 0.12 },
      water: { rate: 1.1, freq: 1200, gain: 0.2 },
    }[surface];
    source.playbackRate.value = profile.rate;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = profile.freq;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(profile.gain, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12);
    source.connect(filter).connect(gain).connect(this.effects);
    source.start();
    source.stop(ctx.currentTime + 0.16);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
  }

  play(event: JourneyEvent): void {
    if (!this.effects || !this.context || this.context.state !== 'running') return;
    const notes = event === 'light' ? [659.25] : event === 'bell' ? [196, 392, 587.33] : [392, 493.88, 587.33];
    notes.forEach((frequency, i) => this.tone(frequency, event === 'bell' ? 4 : 1.6, .12, this.effects!, 'sine', i * .12));
  }
  /** Attach a decoded streamed ambient loop (real audio asset) without blocking boot. */
  setAmbientLoop(id: string, buffer: AudioBuffer | null, level: number): void {
    if (!buffer) return;
    const ctx = this.context;
    if (!ctx || !this.ambient) {
      // Context may not exist yet (gesture-gated). Retry once after first unlock.
      const retry = () => { window.removeEventListener('pointerdown', retry); window.removeEventListener('keydown', retry); this.setAmbientLoop(id, buffer, level); };
      window.addEventListener('pointerdown', retry);
      window.addEventListener('keydown', retry);
      return;
    }
    const existing = this.ambientLoops.get(id);
    if (existing) { try { existing.source.stop(); } catch { /* noop */ } existing.source.disconnect(); existing.gain.disconnect(); }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(this.ambient);
    source.start();
    this.ambientLoops.set(id, { source, gain });
  }

  /** Blend ambient layers by current realm/weather (called from frame/update logic). */
  updateAmbience(nearWater: boolean, rainIntensity: number, realm: 'valley' | 'snow' | 'desert' | 'floating'): void {
    const ctx = this.context;
    if (!ctx) return;
    const wind = this.ambientLoops.get('wind-loop');
    const water = this.ambientLoops.get('water-loop');
    const windTarget = (realm === 'desert' ? 0.22 : realm === 'snow' ? 0.18 : 0.14) + rainIntensity * 0.08;
    const waterTarget = nearWater ? (realm === 'snow' ? 0.08 : 0.22) : 0.0;
    if (wind) wind.gain.gain.setTargetAtTime(windTarget * this.windVolume, ctx.currentTime, 0.8);
    if (water) water.gain.gain.setTargetAtTime(waterTarget * this.windVolume, ctx.currentTime, 0.6);
  }

  private tone(frequency: number, duration: number, level: number, bus: GainNode, type: OscillatorType, delay = 0): void {
    const ctx = this.context!;
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    const start = ctx.currentTime + delay;
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + .07);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(gain).connect(bus);
    oscillator.start(start);
    oscillator.stop(start + duration + .1);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }
}
