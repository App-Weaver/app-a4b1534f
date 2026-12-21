// Zero-asset procedural Web Audio synthesizer for Earthen

const PENTATONIC_HZ = [
  146.83, // D3
  164.81, // E3
  196.0, // G3
  220.0, // A3
  246.94, // B3
  293.66, // D4
  329.63, // E4
  392.0, // G4
];

const COMPLETION_CHORD_HZ = [146.83, 220.0, 293.66, 329.63, 369.99]; // Warm Dmaj9/pentatonic

class EarthenAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxFilter: BiquadFilterNode | null = null;
  private sfxGain: GainNode | null = null;

  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainDriftGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rainLfo: OscillatorNode | null = null;
  private rainBuffer: AudioBuffer | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private soundEnabled = true;
  private rainEnabled = false;
  private dimness = 0;
  private sleeping = false;
  private swapNoteCounter = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.setValueAtTime(this.computeMasterLevel(), ctx.currentTime);
      master.connect(ctx.destination);
      this.masterGain = master;

      const sfxFilter = ctx.createBiquadFilter();
      sfxFilter.type = "lowpass";
      sfxFilter.frequency.setValueAtTime(this.computeSfxCutoff(), ctx.currentTime);
      sfxFilter.Q.setValueAtTime(0.6, ctx.currentTime);

      const sfxGain = ctx.createGain();
      sfxGain.gain.setValueAtTime(1, ctx.currentTime);
      sfxFilter.connect(sfxGain);
      sfxGain.connect(master);

      this.sfxFilter = sfxFilter;
      this.sfxGain = sfxGain;

      // Pre-generate short white noise buffer for ceramic taps & lamp clicks
      this.noiseBuffer = this.createWhiteNoiseBuffer(ctx, 0.25);
      // Pre-generate 5-second seamless brown-pink rain noise buffer
      this.rainBuffer = this.createRainNoiseBuffer(ctx, 5);
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private runWithRunningContext(fn: (ctx: AudioContext) => void): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "running") {
      fn(ctx);
    } else {
      void ctx.resume().then(() => {
        if (ctx.state === "running") {
          fn(ctx);
        }
      });
    }
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createRainNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let brown = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        // Blend soft pink & brown noise for warm, non-hissy night rain
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        const pink = (b0 + b1 + b2 + white * 0.1848) * 0.11;
        brown = (brown + 0.02 * white) / 1.02;
        data[i] = pink * 0.55 + brown * 1.35;
      }
      // Crossfade loop ends smoothly over 0.25s to avoid any seam click
      const fadeSamples = Math.min(Math.floor(ctx.sampleRate * 0.25), Math.floor(length / 4));
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const endIdx = length - fadeSamples + i;
        data[endIdx] = data[endIdx] * (1 - t) + data[i] * t;
      }
    }

    return buffer;
  }

  private computeMasterLevel(): number {
    if (!this.soundEnabled || this.sleeping) return 0.0001;
    // Proportionally soften overall gain from 0.92 down to 0.44 as dimness rises
    return 0.92 - this.dimness * 0.48;
  }

  private computeSfxCutoff(): number {
    return 3600 - this.dimness * 1700;
  }

  private computeRainCutoff(): number {
    return 680 - this.dimness * 300;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    // Play a 1-sample silent buffer to reliably unlock Web Audio on iOS Safari
    try {
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore unlock errors
    }
    if (this.rainEnabled && !this.sleeping && this.soundEnabled) {
      this.startRainNodes();
    }
  }

  public setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(
      Math.max(0.0001, this.masterGain.gain.value),
      now,
    );
    this.masterGain.gain.linearRampToValueAtTime(
      this.computeMasterLevel(),
      now + 0.18,
    );
    if (enabled && this.rainEnabled && !this.sleeping) {
      this.startRainNodes();
    }
  }

  public setRainEnabled(enabled: boolean): void {
    this.rainEnabled = enabled;
    if (enabled) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (!this.sleeping) {
        this.startRainNodes();
      }
    } else {
      this.stopRainNodes(0.45);
    }
  }

  private startRainNodes(): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !this.rainBuffer) return;

    if (this.rainSource && this.rainGain) {
      const now = ctx.currentTime;
      this.rainGain.gain.cancelScheduledValues(now);
      this.rainGain.gain.setValueAtTime(Math.max(0.0001, this.rainGain.gain.value), now);
      this.rainGain.gain.linearRampToValueAtTime(0.24, now + 0.6);
      return;
    }

    const source = ctx.createBufferSource();
    source.buffer = this.rainBuffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(this.computeRainCutoff(), ctx.currentTime);
    filter.Q.setValueAtTime(0.5, ctx.currentTime);

    // Subtle organic volume drift via slow LFO
    const driftGain = ctx.createGain();
    driftGain.gain.setValueAtTime(0.88, ctx.currentTime);

    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.setValueAtTime(0.085, ctx.currentTime);
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.setValueAtTime(0.12, ctx.currentTime);
    lfo.connect(lfoDepth);
    lfoDepth.connect(driftGain.gain);
    lfo.start();

    const rainGain = ctx.createGain();
    const now = ctx.currentTime;
    rainGain.gain.setValueAtTime(0.0001, now);
    rainGain.gain.linearRampToValueAtTime(0.24, now + 0.9);

    source.connect(filter);
    filter.connect(driftGain);
    driftGain.connect(rainGain);
    rainGain.connect(this.masterGain);
    source.start();

    this.rainSource = source;
    this.rainFilter = filter;
    this.rainDriftGain = driftGain;
    this.rainGain = rainGain;
    this.rainLfo = lfo;
  }

  private stopRainNodes(fadeSeconds: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.rainGain || !this.rainSource) return;

    const now = ctx.currentTime;
    const gainNode = this.rainGain;
    const sourceNode = this.rainSource;
    const lfoNode = this.rainLfo;

    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(Math.max(0.0001, gainNode.gain.value), now);
    gainNode.gain.linearRampToValueAtTime(0.0001, now + fadeSeconds);

    this.rainSource = null;
    this.rainFilter = null;
    this.rainDriftGain = null;
    this.rainGain = null;
    this.rainLfo = null;

    setTimeout(() => {
      try {
        sourceNode.stop();
        sourceNode.disconnect();
      } catch {
        // Already stopped
      }
      try {
        lfoNode?.stop();
        lfoNode?.disconnect();
      } catch {
        // Already stopped
      }
      try {
        gainNode.disconnect();
      } catch {
        // Already disconnected
      }
    }, Math.ceil((fadeSeconds + 0.15) * 1000));
  }

  public setDimness(value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.dimness = clamped;
    if (!this.ctx || this.sleeping) return;
    const now = this.ctx.currentTime;

    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.computeMasterLevel(), now, 0.35);
    }
    if (this.sfxFilter) {
      this.sfxFilter.frequency.setTargetAtTime(this.computeSfxCutoff(), now, 0.35);
    }
    if (this.rainFilter) {
      this.rainFilter.frequency.setTargetAtTime(this.computeRainCutoff(), now, 0.35);
    }
  }

  public playPickup(): void {
    if (!this.soundEnabled || this.sleeping) return;
    this.runWithRunningContext((ctx) => {
      if (!this.sfxFilter || !this.noiseBuffer) return;

      const now = ctx.currentTime;

      // Soft ceramic lift brush/tap
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(1450 + Math.random() * 180, now);
      bp.Q.setValueAtTime(1.8, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.24, now + 0.003);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.sfxFilter);
      noise.start(now);
      noise.stop(now + 0.036);

      // Subtle warm stoneware resonance
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(380 + Math.random() * 25, now);
      osc.frequency.exponentialRampToValueAtTime(260, now + 0.045);

      const oGain = ctx.createGain();
      oGain.gain.setValueAtTime(0.0001, now);
      oGain.gain.linearRampToValueAtTime(0.14, now + 0.004);
      oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

      osc.connect(oGain);
      oGain.connect(this.sfxFilter);
      osc.start(now);
      osc.stop(now + 0.065);
    });
  }

  private renderStoneSettle(ctx: AudioContext): void {
    if (!this.sfxFilter || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Warm stoneware body knock (projects cleanly on phone & laptop speakers)
    const body = ctx.createOscillator();
    body.type = "triangle";
    body.frequency.setValueAtTime(420 + Math.random() * 35, now);
    body.frequency.exponentialRampToValueAtTime(185, now + 0.038);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(0.42, now + 0.0025);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.062);

    body.connect(bodyGain);
    bodyGain.connect(this.sfxFilter);
    body.start(now);
    body.stop(now + 0.072);

    // 2. Primary crisp stoneware-on-stone contact transient
    const click1 = ctx.createBufferSource();
    click1.buffer = this.noiseBuffer;

    const bp1 = ctx.createBiquadFilter();
    bp1.type = "bandpass";
    bp1.frequency.setValueAtTime(1350 + Math.random() * 200, now);
    bp1.Q.setValueAtTime(1.6, now);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(0.55, now + 0.002);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    click1.connect(bp1);
    bp1.connect(g1);
    g1.connect(this.sfxFilter);
    click1.start(now);
    click1.stop(now + 0.04);

    // 3. Secondary micro-settle stone clink ~16ms later as tile seats flush
    const t2 = now + 0.016;
    const click2 = ctx.createBufferSource();
    click2.buffer = this.noiseBuffer;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = "bandpass";
    bp2.frequency.setValueAtTime(2100 + Math.random() * 220, t2);
    bp2.Q.setValueAtTime(2.0, t2);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t2);
    g2.gain.linearRampToValueAtTime(0.32, t2 + 0.002);
    g2.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.024);

    click2.connect(bp2);
    bp2.connect(g2);
    g2.connect(this.sfxFilter);
    click2.start(t2);
    click2.stop(t2 + 0.032);

    // 4. Damped ceramic/stone harmonic resonance
    const ring1 = ctx.createOscillator();
    ring1.type = "sine";
    ring1.frequency.setValueAtTime(740 + Math.random() * 45, now);
    ring1.frequency.exponentialRampToValueAtTime(690, now + 0.075);

    const r1Gain = ctx.createGain();
    r1Gain.gain.setValueAtTime(0.0001, now);
    r1Gain.gain.linearRampToValueAtTime(0.22, now + 0.003);
    r1Gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.082);

    ring1.connect(r1Gain);
    r1Gain.connect(this.sfxFilter);
    ring1.start(now);
    ring1.stop(now + 0.092);

    const ring2 = ctx.createOscillator();
    ring2.type = "sine";
    ring2.frequency.setValueAtTime(1180 + Math.random() * 60, now);
    ring2.frequency.exponentialRampToValueAtTime(1120, now + 0.055);

    const r2Gain = ctx.createGain();
    r2Gain.gain.setValueAtTime(0.0001, now);
    r2Gain.gain.linearRampToValueAtTime(0.1, now + 0.002);
    r2Gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    ring2.connect(r2Gain);
    r2Gain.connect(this.sfxFilter);
    ring2.start(now);
    ring2.stop(now + 0.07);
  }

  public playStoneSettle(): void {
    if (!this.soundEnabled || this.sleeping) return;
    this.runWithRunningContext((ctx) => {
      this.renderStoneSettle(ctx);
    });
  }

  public playSwap(placedCorrectly = false, streak = 0): void {
    if (!this.soundEnabled || this.sleeping) return;
    this.runWithRunningContext((ctx) => {
      if (!this.sfxFilter) return;

      // Clearly audible tactile stone placement sound
      this.renderStoneSettle(ctx);

      const now = ctx.currentTime;

      // Quiet, slow-decay warm pentatonic note paired with stone placement
      const noteIndex = placedCorrectly
        ? Math.min(PENTATONIC_HZ.length - 1, Math.max(0, streak))
        : this.swapNoteCounter++ % 5;
      const freq = PENTATONIC_HZ[noteIndex];

      const osc = ctx.createOscillator();
      osc.type = placedCorrectly ? "sine" : "triangle";
      osc.frequency.setValueAtTime(freq, now + 0.01);

      const oGain = ctx.createGain();
      oGain.gain.setValueAtTime(0.0001, now + 0.01);
      oGain.gain.linearRampToValueAtTime(placedCorrectly ? 0.095 : 0.05, now + 0.028);
      oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

      osc.connect(oGain);
      oGain.connect(this.sfxFilter);
      osc.start(now + 0.01);
      osc.stop(now + 0.62);
    });
  }

  public playCornerKnock(): void {
    if (!this.soundEnabled || this.sleeping) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxFilter) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.04);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    osc.connect(gain);
    gain.connect(this.sfxFilter);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playNudge(): void {
    if (!this.soundEnabled || this.sleeping) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxFilter) return;

    const now = ctx.currentTime;
    [293.66, 440.0].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.07);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + i * 0.07);
      gain.gain.linearRampToValueAtTime(0.042, now + i * 0.07 + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.07 + 0.65);

      osc.connect(gain);
      gain.connect(this.sfxFilter!);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.7);
    });
  }

  public playCompletionChord(): void {
    if (!this.soundEnabled || this.sleeping) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxFilter) return;

    const now = ctx.currentTime;
    COMPLETION_CHORD_HZ.forEach((freq, i) => {
      const start = now + i * 0.11;
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.058 - i * 0.005, start + 0.26);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 2.9);

      osc.connect(gain);
      gain.connect(this.sfxFilter!);
      osc.start(start);
      osc.stop(start + 3.0);
    });
  }

  public playLampClickAndFadeOut(fadeSeconds = 2.5): void {
    const ctx = this.ensureContext();
    if (ctx && this.soundEnabled && this.noiseBuffer && this.masterGain) {
      const now = ctx.currentTime;
      // Quiet dual-transient mechanical bedside pull-chain click
      [0, 0.038].forEach((offset, idx) => {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer!;

        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(idx === 0 ? 1850 : 2350, now + offset);
        bp.Q.setValueAtTime(4.0, now + offset);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + offset);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.11 : 0.08, now + offset + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.016);

        noise.connect(bp);
        bp.connect(g);
        g.connect(ctx.destination);
        noise.start(now + offset);
        noise.stop(now + offset + 0.022);
      });
    }

    this.sleeping = true;
    this.stopRainNodes(fadeSeconds);

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(
        Math.max(0.0001, this.masterGain.gain.value),
        now,
      );
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + fadeSeconds);
    }
  }

  public wakeFromSleep(): void {
    this.sleeping = false;
    this.dimness = 0;
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(0.0001, now);
    this.masterGain.gain.linearRampToValueAtTime(
      this.computeMasterLevel(),
      now + 0.8,
    );
    if (this.sfxFilter) {
      this.sfxFilter.frequency.setTargetAtTime(this.computeSfxCutoff(), now, 0.3);
    }
    if (this.rainEnabled && this.soundEnabled) {
      this.startRainNodes();
    }
  }
}

export const earthenAudio = new EarthenAudioEngine();
