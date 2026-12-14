import { WeaponId } from './types';

export class GameAudioEngine {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private tireNoiseGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;
  private initialized = false;

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.initialized = true;

      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;

      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 260;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc.start();

      const bufferSize = this.ctx.sampleRate * 1.5;
      this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = this.noiseBuffer;
      noiseSource.loop = true;

      const screechFilter = this.ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1450;
      screechFilter.Q.value = 4.2;

      this.tireNoiseGain = this.ctx.createGain();
      this.tireNoiseGain.gain.value = 0;

      noiseSource.connect(screechFilter);
      screechFilter.connect(this.tireNoiseGain);
      this.tireNoiseGain.connect(this.ctx.destination);
      noiseSource.start();

      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 650;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.ctx.destination);
      this.sirenOsc.start();
    } catch {
      // Ignore Web Audio blocks
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (m) this.silenceContinuous();
  }

  public silenceContinuous(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain?.gain.setTargetAtTime(0, t, 0.05);
    this.tireNoiseGain?.gain.setTargetAtTime(0, t, 0.05);
    this.sirenGain?.gain.setTargetAtTime(0, t, 0.05);
  }

  public updateContinuous(
    inVehicle: boolean,
    rpm: number,
    throttle: number,
    isDrifting: boolean,
    speedMph: number,
    sirenActive: boolean,
    timeSec: number
  ): void {
    if (!this.ctx || !this.initialized || this.muted) {
      this.silenceContinuous();
      return;
    }
    const t = this.ctx.currentTime;

    if (inVehicle) {
      const freq = 38 + (rpm / 7500) * 115;
      this.engineOsc?.frequency.setTargetAtTime(freq, t, 0.04);
      const vol = 0.025 + throttle * 0.035 + Math.min(0.02, speedMph * 0.0002);
      this.engineGain?.gain.setTargetAtTime(vol, t, 0.06);

      const screechVol = isDrifting && speedMph > 16 ? Math.min(0.045, speedMph * 0.0006) : 0;
      this.tireNoiseGain?.gain.setTargetAtTime(screechVol, t, 0.05);
    } else {
      this.engineGain?.gain.setTargetAtTime(0, t, 0.05);
      this.tireNoiseGain?.gain.setTargetAtTime(0, t, 0.05);
    }

    if (sirenActive) {
      const wail = 720 + Math.sin(timeSec * 5.2) * 210;
      this.sirenOsc?.frequency.setTargetAtTime(wail, t, 0.03);
      this.sirenGain?.gain.setTargetAtTime(0.026, t, 0.05);
    } else {
      this.sirenGain?.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  public playCollision(intensity: number): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.16);
    gain.gain.setValueAtTime(0.14 * intensity, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.19);
  }

  public playWeaponFire(weaponId: WeaponId): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;

    if (weaponId === 'FISTS') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(55, t + 0.09);
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.11);
      return;
    }

    if (!this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const g = this.ctx.createGain();

    const dur = weaponId === 'SHOTGUN' ? 0.24 : weaponId === 'RIFLE' ? 0.16 : 0.11;
    filter.frequency.setValueAtTime(
      weaponId === 'SHOTGUN' ? 1100 : weaponId === 'SMG' ? 2400 : 1850,
      t
    );
    filter.frequency.exponentialRampToValueAtTime(220, t + dur);

    g.gain.setValueAtTime(weaponId === 'SHOTGUN' ? 0.22 : 0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  public playChime(kind: 'LANDMARK' | 'MISSION' | 'HORN' | 'REPAIR'): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;

    if (kind === 'HORN') {
      const o1 = this.ctx.createOscillator();
      const o2 = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o1.type = 'sawtooth';
      o2.type = 'sawtooth';
      o1.frequency.value = 349.23;
      o2.frequency.value = 440;
      g.gain.setValueAtTime(0.045, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      o1.connect(g);
      o2.connect(g);
      g.connect(this.ctx.destination);
      o1.start(t);
      o2.start(t);
      o1.stop(t + 0.25);
      o2.stop(t + 0.25);
      return;
    }

    const notes =
      kind === 'MISSION'
        ? [523.25, 659.25, 783.99, 1046.5]
        : kind === 'REPAIR'
        ? [440, 554.37, 659.25]
        : [587.33, 783.99];

    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const start = t + idx * 0.08;
      g.gain.setValueAtTime(0.07, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }
}
