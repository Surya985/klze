import {
  EngineParams,
  EngineTelemetry,
  VARIANT_SPECS,
  computeVrisState,
} from '../types/engine';

/**
 * Sample-accurate physical AudioWorklet processor modeling the Mazda KL-series
 * 60° V6 2.5L exhaust & VRIS intake acoustics:
 *  - Crank-angle 1-2-3-4-5-6 firing alternating Rear (1-3-5) & Front (2-4-6) banks
 *  - Fractional delay line for unequal front vs rear downpipe arrival offset
 *  - Sharp compression-dependent blowdown valve-opening shock + tip-in pressure jump
 *  - Cycle-to-cycle combustion wobble (air charge, fuel spray, residual gas)
 *  - Flow-separation eddy noise (bends, slip joints, weld rasp)
 *  - Open-pipe quarter-wave / half-wave standing wave waveguide + modal cavity filters
 *  - Wall material damping (mild steel / stainless / titanium)
 *  - Rear bumper / asphalt / cabin boundary reflection
 *  - VRIS dual-shutter intake resonance
 */
const WORKLET_CODE = `
class KLV6Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    this.crankDeg = 0;
    this.rpm = 1400;
    this.throttle = 0;
    this.prevThrottle = 0;
    this.tipInBoost = 0;
    this.running = true;

    // Last firing index (0..5)
    this.lastFireIdx = -1;
    // Per-cylinder active pulse states
    this.cylPulses = new Array(6).fill(null).map(() => ({
      age: 999999,
      amp: 0,
      width: 0.004,
      sharp: 1.0,
      wobblePitch: 1.0,
      bank: 0, // 0 rear (1,3,5), 1 front (2,4,6)
      cut: false,
      raspAmp: 0,
    }));

    // Cylinder 1-2-3-4-5-6 crank phase angles & banks
    // 1(R)=0, 2(F)=120, 3(R)=240, 4(F)=360, 5(R)=480, 6(F)=600
    this.fireAngles = [0, 120, 240, 360, 480, 600];
    this.cylBanks = [0, 1, 0, 1, 0, 1];
    // Subtle intrinsic per-cylinder flow variation
    this.cylBias = [1.02, 0.96, 1.05, 0.94, 0.99, 1.04];

    // Delay lines
    // Front bank unequal downpipe arrival delay (max ~25ms)
    this.frontDelayBuf = new Float32Array(Math.ceil(this.sr * 0.03));
    this.frontDelayIdx = 0;

    // Exhaust waveguide pipe delay (quarter/half-wave standing resonance, max 35ms)
    this.pipeBuf = new Float32Array(Math.ceil(this.sr * 0.04));
    this.pipeIdx = 0;
    this.pipeLp = 0;

    // Underbody / asphalt / cabin boundary early reflection delay (max 45ms)
    this.reflBuf = new Float32Array(Math.ceil(this.sr * 0.05));
    this.reflIdx = 0;
    this.reflLp = 0;

    // Simple PRNG for fast deterministic-free noise
    this.rng = 0x12345678;

    // State-variable filter helper states (bandpass/lowpass/highpass)
    this.svf = {
      m1: { lp: 0, bp: 0 }, // ~118 Hz primary pipe mode
      m2: { lp: 0, bp: 0 }, // ~227 Hz 2nd harmonic hollow bark
      m3: { lp: 0, bp: 0 }, // ~358 Hz quarter-wave ring
      m4: { lp: 0, bp: 0 }, // ~528 Hz mid bark overtone
      shell: { lp: 0, bp: 0 }, // metallic wall ring
      rasp: { lp: 0, bp: 0 },  // bend turbulence eddy band
      raspHi: { lp: 0, bp: 0 },// crisp stainless crack
      vris: { lp: 0, bp: 0 },  // intake VRIS cavity
      sub: { lp: 0, bp: 0 },      // heavy displacement chest punch
      deepBass: { lp: 0, bp: 0 }, // sub-bass rumble (idle to 4,200 RPM)
      outLp: 0,
      preDcX: 0,
      preDcY: 0,
      dcX: 0,
      dcY: 0,
      lfoPhase: 0,
    };

    // Parameters pushed from main thread
    this.p = {
      rpm: 1400,
      throttle: 0,
      running: 1,
      compressionRatio: 10.0,
      wobble: 1.0,
      downpipeOffsetMs: 0.0,
      mergeSharpness: 0.0,
      primaryLength: 1.11,
      pipeDiameterMm: 76,
      materialCode: 0, // 0 mild steel, 1 stainless, 2 titanium
      turbulenceRasp: 0.50,
      boundaryReflection: 1.0,
      vrisHz: 195,
      vrisGain: 0.25,
      limiterCut: 0,
      tipInBoost: 0,
      cabinMicMode: 0,
      masterVolume: 0.78,
    };

    this.port.onmessage = (e) => {
      if (e.data && typeof e.data === 'object') {
        Object.assign(this.p, e.data);
      }
    };

    this.telemetryCounter = 0;
  }

  rand() {
    let x = this.rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x >>> 0;
    return (this.rng / 4294967296) * 2 - 1;
  }

  stepSVF(state, input, fc, q) {
    const clampedFc = Math.min(Math.max(fc, 22), this.sr * 0.42);
    const f = 2 * Math.sin(Math.PI * clampedFc / this.sr);
    const damp = Math.min(Math.max(1 / q, 0.05), 1.8);
    const hp = input - state.lp - damp * state.bp;
    state.bp += f * hp;
    state.lp += f * state.bp;
    return state;
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || !output[0]) return true;
    const outL = output[0];
    const outR = output[1];
    const n = outL.length;

    const p = this.p;
    const isRunning = p.running > 0.5;
    const sr = this.sr;
    const invSr = 1 / sr;

    // Smooth control changes per block
    const rpmTarget = Math.max(0, p.rpm);
    const thrTarget = Math.min(Math.max(p.throttle, 0), 1);

    // Pipe geometry scaling based on primary length & diameter
    // Calibrated so defaults (len 1.04, dia 57mm) hit the exact measured video peaks:
    // ~118 Hz, ~227 Hz, ~358 Hz, ~528 Hz
    const lenScale = 1.0 / Math.max(0.7, p.primaryLength);
    const diaNorm = (p.pipeDiameterMm - 57) / 19; // -0.63..+1.0
    const diaPitch = 1.0 - diaNorm * 0.14; // larger pipe drops pitch & hollows out
    const modalScale = lenScale * diaPitch;

    // Front bank delay in samples (unequal downpipe routing)
    const frontDelaySamples = Math.min(
      Math.max(Math.round((p.downpipeOffsetMs * 0.001) * sr), 0),
      this.frontDelayBuf.length - 2
    );

    // Waveguide pipe length (tuned to fundamental standing wave near ~115 Hz at default)
    const pipeFreq = 114 * modalScale;
    const pipeDelaySamples = Math.min(
      Math.max(Math.round(sr / Math.max(pipeFreq, 45)), 20),
      this.pipeBuf.length - 2
    );

    // Reflection delay (~11.5 ms underbody/cabin bounce)
    const reflSamples = Math.min(
      Math.round(0.0115 * sr),
      this.reflBuf.length - 2
    );

    // Compression ratio sharpens blowdown edge (9.2 KL-DE -> 10.0 KL-ZE)
    const compFactor = 0.78 + Math.max(0, p.compressionRatio - 8.5) * 0.22;

    // Wall material damping profile (open hi-fi clarity — no boxy muffling)
    let shellFc = 2250;
    let shellQ = 2.2;
    let shellGain = 0.09;
    let outLpAlpha = 0.85;
    if (p.materialCode === 0) {
      // Mild steel: clean, warm, full-range with subtle wall damping
      shellFc = 1520;
      shellQ = 1.6;
      shellGain = 0.055;
      outLpAlpha = 0.76;
    } else if (p.materialCode === 1) {
      // Thin stainless steel: crisp presence
      shellFc = 2380;
      shellQ = 2.6;
      shellGain = 0.12;
      outLpAlpha = 0.86;
    } else {
      // Titanium: sharp thin-wall shimmer
      shellFc = 3300;
      shellQ = 3.4;
      shellGain = 0.18;
      outLpAlpha = 0.94;
    }

    // Optional cabin mic rolloff (off by default for clean studio audio quality)
    const micLpAlpha = p.cabinMicMode > 0.5 ? Math.min(outLpAlpha, 0.36) : outLpAlpha;

    for (let i = 0; i < n; i++) {
      // Smooth per-sample slew prevents stair-step stutter between frames on hard 0 -> 100% pulls
      this.rpm += (rpmTarget - this.rpm) * 0.0022;
      this.throttle += (thrTarget - this.throttle) * 0.0018;
      const tipIn = p.tipInBoost;

      if (!isRunning && this.rpm < 40) {
        outL[i] = 0;
        if (outR) outR[i] = 0;
        continue;
      }

      // Advance crank angle (degrees per sample: RPM / 60 * 360 / sr = RPM * 6 / sr)
      const degPerSample = this.rpm * 6 * invSr;
      const prevDeg = this.crankDeg;
      this.crankDeg = (this.crankDeg + degPerSample) % 720;

      // Subtle low-RPM idle hunting LFO (organic breathing)
      this.svf.lfoPhase += invSr * 2.15;
      const lfo = Math.sin(this.svf.lfoPhase);

      // Check cylinder firing crossings (1-2-3-4-5-6)
      for (let c = 0; c < 6; c++) {
        const fa = this.fireAngles[c];
        const crossed = (fa === 0)
          ? (prevDeg > 600 && this.crankDeg < 120)
          : (prevDeg < fa && this.crankDeg >= fa);

        if (crossed) {
          this.lastFireIdx = c;
          const isCut = false;
          // Use 3000 RPM floor for pulse smoothness & wobble damping so low RPM sounds as smooth as 3k
          const smoothRpm = Math.max(this.rpm, 3000);

          // Taper random combustion wobble & per-cylinder bias cleanly at high RPM (>6000) so 9k+ screams pure with zero limiter flutter
          const highClean = Math.max(0.0, 1.0 - Math.max(0, this.rpm - 5800) / 2800);
          const wobbleEnv = p.wobble * (1.0 - Math.min(smoothRpm / 6200, 0.78)) * (1.0 - this.throttle * 0.35) * highClean;
          const jitterAmp = 1.0 + this.rand() * wobbleEnv * 0.32;
          const bias = 1.0 + (this.cylBias[c] - 1.0) * highClean;

          // Base cylinder pressure (displacement + throttle + gentle tip-in warmth, no sudden air blast)
          const load = 0.24 + Math.pow(this.throttle, 0.78) * 0.85 + tipIn * 0.14;
          const pulseAmp = load * compFactor * jitterAmp * bias;

          // Pulse duration overlaps seamlessly below 3000 RPM AND scales down cleanly to 0.00075s at 9,800 RPM
          const periodSec = 20 / Math.max(this.rpm, 250);
          const rawWidth = periodSec * (0.48 - this.throttle * 0.06);
          const lowSmooth = this.rpm < 3000 ? 1.0 - Math.max(0, (this.rpm - 1200) / 1800) : 0.0;
          const widthSec = this.rpm < 3000
            ? Math.min(Math.max(rawWidth * (1.0 + lowSmooth * 0.28), 0.00075), 0.0185)
            : Math.min(Math.max(rawWidth, 0.00075), 0.0115);

          // Edge sharpness: shallow Y-merge + high CR + subtle tip-in
          const sharp = 0.8 + p.mergeSharpness * 1.15 + tipIn * 0.25 + (p.compressionRatio - 9.0) * 0.38;

          const cp = this.cylPulses[c];
          // Sub-sample fractional firing alignment eliminates integer-sample jitter/stutter at 8k–9.8k RPM!
          const overDeg = fa === 0 ? this.crankDeg : this.crankDeg - fa;
          const fracAge = degPerSample > 0 ? Math.max(0, Math.min(0.999, overDeg / degPerSample)) : 0;
          cp.age = fracAge;
          cp.amp = pulseAmp;
          cp.width = widthSec;
          cp.sharp = sharp;
          cp.wobblePitch = 1.0 + this.rand() * wobbleEnv * 0.05;
          cp.bank = this.cylBanks[c];
          cp.cut = isCut;
          // Keep turbulence rasp proportional to actual engine speed/smooth load rather than spiking on 0->75% tip-in
          const smoothLoad = 0.35 + this.throttle * 0.65;
          cp.raspAmp = smoothLoad * p.turbulenceRasp * (0.55 + 0.45 * highClean);
        }
      }

      // Accumulate rear & front bank exhaust waves separately
      let rearSig = 0;
      let frontSig = 0;
      let intakePulse = 0;
      let turbEnergy = 0;

      for (let c = 0; c < 6; c++) {
        const cp = this.cylPulses[c];
        const tSec = cp.age * invSr;
        if (tSec < cp.width * 3.8) {
          const u = tSec / Math.max(cp.width, 0.0005);

          // 1. Sharp unfiltered blowdown shock (gently smoothed below 3000 RPM to match 3k smoothness)
          const attackMult = this.rpm < 3000 ? 10.5 * (0.62 + 0.38 * (this.rpm / 3000)) : 10.5;
          const attack = 1.0 - Math.exp(-u * (attackMult * cp.sharp));
          const decay = Math.exp(-u * 2.15);
          const blowdown = attack * decay;

          // 2. Heavy 2.5L cylinder displacement pressure wave (extended overlap below 3000 RPM)
          const bodySpan = this.rpm < 3000 ? 1.35 + (1.0 - this.rpm / 3000) * 0.45 : 1.35;
          const body = u < bodySpan ? Math.sin((u * Math.PI) / bodySpan) * (1.0 - 0.15 * u) : 0;

          // 3. Asymmetric harmonic spike for V6 bark edge (gives strong 2nd & 3rd harmonics)
          const barkEdge = Math.exp(-u * (5.8 + p.mergeSharpness * 2.5)) * Math.sin(u * 9.5 * cp.wobblePitch) * (0.32 + p.mergeSharpness * 0.25);

          // Combine pulse
          const pVal = cp.amp * (body * 0.62 + blowdown * (0.68 + 0.35 * p.mergeSharpness) + barkEdge * (0.55 + this.throttle * 0.45));

          if (cp.bank === 0) {
            rearSig += pVal;
          } else {
            frontSig += pVal;
          }

          // Flow-separation eddy excitation (in-phase with peak exhaust velocity)
          turbEnergy += cp.raspAmp * blowdown * cp.amp;

          // Intake stroke pulse proxy for VRIS cavity
          intakePulse += body * (0.28 + this.throttle * 0.92 + tipIn * 0.4) * (cp.cut ? 0.2 : 1.0);

          cp.age++;
        }
      }

      // Route front bank through unequal-length downpipe delay line
      this.frontDelayBuf[this.frontDelayIdx] = frontSig;
      let readFrontIdx = this.frontDelayIdx - frontDelaySamples;
      if (readFrontIdx < 0) readFrontIdx += this.frontDelayBuf.length;
      const frontDelayed = this.frontDelayBuf[readFrontIdx];
      this.frontDelayIdx = (this.frontDelayIdx + 1) % this.frontDelayBuf.length;

      // Y-pipe merge, then immediately DC-block raw positive-only combustion pulses!
      // Without pre-DC-blocking, 100% throttle pushes positive DC into Math.tanh and collapses AC volume by 30+ dB.
      const merged = rearSig + frontDelayed;
      const mAc = merged - this.svf.preDcX + 0.996 * this.svf.preDcY;
      this.svf.preDcX = merged;
      this.svf.preDcY = mAc;

      // Gentle standing-wave waveguide pipe resonance (prevents deep -10 dB comb nulls at 2.6k/4.5k/8k)
      const highGentle = Math.max(0.0, Math.min(1.0, (this.rpm - 6500) / 3300));
      let pReadIdx = this.pipeIdx - pipeDelaySamples;
      if (pReadIdx < 0) pReadIdx += this.pipeBuf.length;
      const pipeDelayed = this.pipeBuf[pReadIdx];
      this.pipeLp += (pipeDelayed - this.pipeLp) * (0.28 + (1.0 - p.mergeSharpness) * 0.08);
      const feedback = -0.12 * (1.0 - highGentle * 0.2);
      const pipeOut = mAc + this.pipeLp * 0.14;
      this.pipeBuf[this.pipeIdx] = mAc + this.pipeLp * feedback;
      this.pipeIdx = (this.pipeIdx + 1) % this.pipeBuf.length;

      // Turbulent eddy rasp noise — rich gritty straight-pipe bite at mid/high RPM (zero tip-in air blast)
      const smoothRpm = Math.max(this.rpm, 3000);
      const highGrit = Math.max(0.0, Math.min(1.0, (this.rpm - 4600) / 4200));
      // Very slight extra exhaust turbulence fading in from 6,000 RPM to redline
      const redlineTurb = Math.max(0.0, Math.min(1.0, (this.rpm - 6000) / 2000));
      const white = this.rand();
      const rpmRaspScale = (0.28 + Math.min(smoothRpm / 4200, 1.0) * 0.82 + highGrit * 0.35) * (1.0 + redlineTurb * 0.12);
      const raspExc = white * turbEnergy * rpmRaspScale * (0.55 + this.throttle * 0.45);
      this.stepSVF(this.svf.rasp, raspExc, 780 + Math.min(smoothRpm, 8200) * 0.10, 2.2);
      this.stepSVF(this.svf.raspHi, raspExc, 1920 + Math.min(smoothRpm, 8200) * 0.12, 2.5);

      // Broad, overlapping pipe modal resonances (eliminates deep volume valleys between modes!)
      const hollowBoost = 1.0 + Math.max(0, diaNorm) * 0.22 + (1.0 - p.mergeSharpness) * 0.25;
      this.stepSVF(this.svf.m1, pipeOut, 118 * modalScale, 1.35);
      this.stepSVF(this.svf.m2, pipeOut, 227 * modalScale, 1.40);
      this.stepSVF(this.svf.m3, pipeOut, 358 * modalScale, 1.50);
      this.stepSVF(this.svf.m4, pipeOut, 528 * modalScale, 1.45);

      // Heavy low-end displacement body (~62 Hz - 95 Hz sub/chest punch) fed by clean zero-centered AC
      this.stepSVF(this.svf.sub, mAc, 72 * lenScale, 1.2);
      // Smooth cosine bass taper across 4,200 -> 7,800 RPM
      const bassPhase = Math.max(0.0, Math.min(1.0, (this.rpm - 4200) / 3600));
      const lowBassFactor = 0.5 * (1.0 + Math.cos(Math.PI * bassPhase));
      const midComp = 1.0 + (1.0 - lowBassFactor) * 0.34;
      this.stepSVF(this.svf.deepBass, mAc, 58 * lenScale, 1.1);

      // Metallic pipe wall shell ringing (rich raw straight-pipe texture all the way to redline)
      const shellExc = pipeOut + raspExc * 0.62;
      this.stepSVF(this.svf.shell, shellExc, shellFc + Math.min(smoothRpm, 7800) * 0.09, shellQ);

      // 100% pure physical exhaust spectrum
      let exhaust =
        pipeOut * (0.68 * midComp) +
        this.svf.sub.lp * (0.48 + p.boundaryReflection * 0.30) * (1.0 + lowBassFactor * 0.75) +
        this.svf.deepBass.lp * (lowBassFactor * 0.55) +
        this.svf.m1.bp * (0.42 + lowBassFactor * 0.18) +
        this.svf.m2.bp * (0.44 * hollowBoost * (1.0 + (1.0 - lowBassFactor) * 0.18)) +
        this.svf.m3.bp * (0.34 * midComp) +
        this.svf.m4.bp * (0.28 + this.throttle * 0.22) * midComp +
        this.svf.rasp.bp * (0.30 + p.turbulenceRasp * 0.32) * (1.0 + highGrit * 0.42 + redlineTurb * 0.14) +
        this.svf.raspHi.bp * (0.14 + p.turbulenceRasp * 0.20) * (1.0 + highGrit * 0.26 + redlineTurb * 0.09) +
        this.svf.shell.bp * shellGain * (0.45 + this.throttle * 0.80) * (1.0 + highGrit * 0.30);

      // Slight idle bass swell matching natural engine breathing
      exhaust *= 1.0 + lfo * 0.03 * (1.0 - this.throttle) * (1.0 - Math.min(this.rpm / 5000, 1.0));

      // VRIS dual-shutter intake cavity (clean, zero air-whoosh noise blast on tip-in)
      this.stepSVF(this.svf.vris, intakePulse, p.vrisHz, 2.4);
      const intakeSig = this.svf.vris.bp * p.vrisGain * (0.24 + this.throttle * 0.65) * midComp;

      // Gentle rear exit / asphalt reflection (no deep comb cancellation)
      this.reflBuf[this.reflIdx] = exhaust;
      let rReadIdx = this.reflIdx - reflSamples;
      if (rReadIdx < 0) rReadIdx += this.reflBuf.length;
      const rVal = this.reflBuf[rReadIdx];
      this.reflLp += (rVal - this.reflLp) * 0.20;
      this.reflIdx = (this.reflIdx + 1) % this.reflBuf.length;

      let total = exhaust + this.reflLp * (0.09 * p.boundaryReflection) + intakeSig * 0.32;

      // Clean warm saturation on zero-centered AC waveform (zero DC collapse, zero hard-clip stutter!)
      const drive = 1.18 + this.throttle * 0.48 + highGrit * 0.22;
      const driven = total * drive * 0.48;
      total = Math.tanh(driven + driven * Math.abs(driven) * 0.08);

      // Full-range clean output filter (only muffles if optional Cabin Mic mode is toggled ON)
      this.svf.outLp += (total - this.svf.outLp) * micLpAlpha;
      let finalSig = this.svf.outLp;

      // Residual DC blocker
      const dcOut = finalSig - this.svf.dcX + 0.995 * this.svf.dcY;
      this.svf.dcX = finalSig;
      this.svf.dcY = dcOut;

      finalSig = dcOut * p.masterVolume * 0.92;

      // Subtle clean stereo width + transparent headroom ceiling
      if (outR) {
        const lRaw = finalSig + this.svf.vris.bp * 0.018;
        const rRaw = finalSig - this.svf.vris.bp * 0.018 + (this.reflLp * 0.018 * p.boundaryReflection);
        outL[i] = Math.tanh(lRaw * 0.92) * 0.95;
        outR[i] = Math.tanh(rRaw * 0.92) * 0.95;
      } else {
        outL[i] = Math.tanh(finalSig * 0.92) * 0.95;
      }
    }

    this.telemetryCounter++;
    if (this.telemetryCounter % 2 === 0) {
      this.port.postMessage({
        crankDeg: this.crankDeg,
        activeCylinder: this.lastFireIdx >= 0 ? this.lastFireIdx + 1 : 1,
      });
    }

    return true;
  }
}

registerProcessor('kl-v6-processor', KLV6Processor);
`;

export class KLV6AudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private bassShelf: BiquadFilterNode | null = null;
  private presencePeak: BiquadFilterNode | null = null;
  private trebleShelf: BiquadFilterNode | null = null;

  private running = false;
  private params: EngineParams;
  private rpm = 1400;
  private throttle = 0;
  private prevThrottle = 0;
  private tipInBoost = 0;
  private crankDeg = 0;
  private activeCylinder = 1;
  private limiterActive = false;
  private limiterTimer = 0;
  private lastTickMs = 0;

  private onTelemetry?: (t: EngineTelemetry) => void;
  private freqBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(1024));
  private timeBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(1024));

  constructor(initialParams: EngineParams) {
    this.params = { ...initialParams };
    this.rpm = initialParams.idleRpm;
  }

  public setTelemetryCallback(cb: (t: EngineTelemetry) => void) {
    this.onTelemetry = cb;
  }

  public updateParams(next: EngineParams) {
    this.params = { ...next };
    this.syncAudioNodes();
  }

  public setThrottle(value: number) {
    this.throttle = Math.min(Math.max(value, 0), 1);
  }

  public getThrottle(): number {
    return this.throttle;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public getAnalyserData(): { freq: Uint8Array; time: Uint8Array; sampleRate: number } {
    if (this.analyser && this.running) {
      this.analyser.getByteFrequencyData(this.freqBins);
      this.analyser.getByteTimeDomainData(this.timeBins);
    }
    return {
      freq: this.freqBins,
      time: this.timeBins,
      sampleRate: this.ctx?.sampleRate ?? 48000,
    };
  }

  public async start(): Promise<void> {
    if (this.running) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      await this.ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);

      this.workletNode = new AudioWorkletNode(this.ctx, 'kl-v6-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });

      this.workletNode.port.onmessage = (e) => {
        if (typeof e.data?.crankDeg === 'number') {
          this.crankDeg = e.data.crankDeg;
        }
        if (typeof e.data?.activeCylinder === 'number') {
          this.activeCylinder = e.data.activeCylinder;
        }
      };

      // Studio-grade post-EQ chain (full-range clarity with slightly tamed treble at 8k–9.8k)
      this.bassShelf = this.ctx.createBiquadFilter();
      this.bassShelf.type = 'lowshelf';
      this.bassShelf.frequency.value = 135;
      this.bassShelf.gain.value = 5.5;

      this.presencePeak = this.ctx.createBiquadFilter();
      this.presencePeak.type = 'peaking';
      this.presencePeak.frequency.value = 230;
      this.presencePeak.Q.value = 1.1;
      this.presencePeak.gain.value = 3.2;

      this.trebleShelf = this.ctx.createBiquadFilter();
      this.trebleShelf.type = 'highshelf';
      this.trebleShelf.frequency.value = 3400;
      this.trebleShelf.gain.value = -1.5;

      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = 0.0;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.72;
      this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.timeBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      this.workletNode.connect(this.bassShelf);
      this.bassShelf.connect(this.presencePeak);
      this.presencePeak.connect(this.trebleShelf);
      this.trebleShelf.connect(this.gainNode);
      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.running = true;
    this.rpm = Math.max(this.params.idleRpm * 0.92, 650);
    this.lastTickMs = performance.now();

    if (this.gainNode && this.ctx) {
      this.gainNode.gain.cancelScheduledValues(this.ctx.currentTime);
      this.gainNode.gain.setValueAtTime(0.01, this.ctx.currentTime);
      this.gainNode.gain.linearRampToValueAtTime(1.0, this.ctx.currentTime + 0.14);
    }
    this.syncAudioNodes();
  }

  public stop() {
    if (!this.running) return;
    this.running = false;
    this.throttle = 0;
    this.tipInBoost = 0;
    this.limiterActive = false;

    if (this.gainNode && this.ctx) {
      const t = this.ctx.currentTime;
      this.gainNode.gain.cancelScheduledValues(t);
      this.gainNode.gain.setTargetAtTime(0, t, 0.09);
    }
    this.pushWorkletState();
  }

  public dispose() {
    this.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private syncAudioNodes() {
    if (!this.ctx || !this.bassShelf || !this.presencePeak) return;
    const now = this.ctx.currentTime;
    // Boundary reflection controls low shelf reinforcement
    const shelfDb = this.params.cabinMicMode
      ? 2.0 + this.params.boundaryReflection * 6.5
      : -0.5 + this.params.boundaryReflection * 4.5;
    this.bassShelf.gain.setTargetAtTime(shelfDb, now, 0.05);

    // Pipe diameter & merge sharpness shape the 227Hz bark hollow peak
    const diaShift = (this.params.pipeDiameterMm - 57) * -1.4;
    this.presencePeak.frequency.setTargetAtTime(227 + diaShift, now, 0.05);
    this.presencePeak.gain.setTargetAtTime(2.0 + (1.0 - this.params.mergeSharpness) * 3.0, now, 0.05);
  }

  private pushWorkletState() {
    if (!this.workletNode) return;
    // Cap acoustic sound engine at 8,000 RPM while gauge/redline remains at 9,800 RPM
    const audioRpm = Math.min(this.rpm, 8000);
    const vris = computeVrisState(this.rpm, this.params);
    const matCode =
      this.params.pipeMaterial === 'mild_steel'
        ? 0
        : this.params.pipeMaterial === 'stainless'
        ? 1
        : 2;

    const vrisGain =
      vris.stageCode === 'closed'
        ? 0.24
        : vris.stageCode === 'stage1'
        ? 0.36
        : vris.stageCode === 'stage2'
        ? 0.44
        : 0.32;

    // Smooth cosine bass shelf taper across 4,200 -> 7,800 RPM (no sudden volume drop at 3k–4.5k!)
    if (this.ctx && this.bassShelf && this.presencePeak) {
      const bassPhase = Math.max(0.0, Math.min(1.0, (audioRpm - 4200) / 3600));
      const lowBassFactor = 0.5 * (1.0 + Math.cos(Math.PI * bassPhase));
      const baseShelf = this.params.cabinMicMode
        ? 1.5 + this.params.boundaryReflection * 3.5
        : 0.0 + this.params.boundaryReflection * 3.0;
      const boostedShelf = baseShelf + lowBassFactor * 5.0;
      this.bassShelf.gain.setTargetAtTime(boostedShelf, this.ctx.currentTime, 0.06);

      // Gentle midrange compensation as bass shelf eases up so volume stays rock-solid
      const diaShift = (this.params.pipeDiameterMm - 57) * -1.4;
      this.presencePeak.frequency.setTargetAtTime(227 + diaShift, this.ctx.currentTime, 0.06);
      const presGain = 2.0 + (1.0 - this.params.mergeSharpness) * 2.5 + (1.0 - lowBassFactor) * 1.8;
      this.presencePeak.gain.setTargetAtTime(presGain, this.ctx.currentTime, 0.06);
    }

    // Slight treble trim above 7,000 RPM (keeps raw high-RPM grit without shrill fizz)
    if (this.ctx && this.trebleShelf) {
      const highTrimFactor = Math.max(0.0, Math.min(1.0, (audioRpm - 7000) / 2600));
      const trebleDb = this.params.cabinMicMode ? -3.0 - highTrimFactor * 2.0 : -0.8 - highTrimFactor * 2.0;
      this.trebleShelf.gain.setTargetAtTime(trebleDb, this.ctx.currentTime, 0.05);
    }

    this.workletNode.port.postMessage({
      rpm: audioRpm,
      throttle: this.throttle,
      running: this.running ? 1 : 0,
      compressionRatio: this.params.compressionRatio,
      wobble: this.params.combustionWobble,
      downpipeOffsetMs: this.params.downpipeOffsetMs,
      mergeSharpness: this.params.mergeSharpness,
      primaryLength: this.params.primaryLength,
      pipeDiameterMm: this.params.pipeDiameterMm,
      materialCode: matCode,
      turbulenceRasp: this.params.turbulenceRasp,
      boundaryReflection: this.params.boundaryReflection,
      vrisHz: vris.resonantHz,
      vrisGain,
      limiterCut: 0,
      tipInBoost: this.tipInBoost,
      cabinMicMode: this.params.cabinMicMode ? 1 : 0,
      masterVolume: this.params.masterVolume,
    });
  }

  /** Step physical RPM dynamics (called from requestAnimationFrame) */
  public step(nowMs: number): EngineTelemetry {
    const dt = Math.min(Math.max((nowMs - this.lastTickMs) / 1000, 0.001), 0.05);
    this.lastTickMs = nowMs;

    const spec = VARIANT_SPECS[this.params.variant];

    // Gentle throttle tip-in rise (no sudden air-whoosh blast on 0 -> 50/75% throttle)
    const dThrottle = (this.throttle - this.prevThrottle) / dt;
    this.prevThrottle = this.throttle;
    if (dThrottle > 0.6 && this.running) {
      this.tipInBoost = Math.min(0.28, this.tipInBoost + dThrottle * 0.03);
    }
    this.tipInBoost = Math.max(0, this.tipInBoost - dt * 3.5);

    if (this.running) {
      // Idle governor & organic rumble fluctuation
      const idleWobble =
        Math.sin(nowMs * 0.0065) * 18 * this.params.combustionWobble +
        Math.sin(nowMs * 0.017) * 11 * this.params.combustionWobble;
      const effectiveIdle = this.params.idleRpm + idleWobble;

      // Torque curve & unloaded free-rev acceleration (KL-ZE revs slightly brisker)
      const isZe = this.params.variant === 'KL-ZE';
      const flywheelFactor = isZe ? 1.12 : 0.96;
      const revNorm = Math.min(this.rpm / spec.fuelCutRpm, 1.0);
      const torqueBand = 0.72 + Math.sin(revNorm * Math.PI * 0.85) * 0.42;

      // Natural engine braking & friction rises sharply with RPM
      const friction = 920 + this.rpm * 0.72;
      const driveTorque =
        this.throttle * (8800 * flywheelFactor * torqueBand) +
        (this.rpm < effectiveIdle ? (effectiveIdle - this.rpm) * 12.5 : 0);

      // No fuel-cut rev limiter bounce or sound — clamp smoothly at redline (9,800 RPM)
      this.limiterActive = false;
      this.limiterTimer = 0;

      const netAccel = driveTorque - friction * (0.68 + (1.0 - this.throttle) * 0.65);

      this.rpm += netAccel * dt;
      if (this.rpm < Math.max(effectiveIdle - 90, 520)) {
        this.rpm = Math.max(effectiveIdle - 90, 520);
      }
      if (this.rpm > spec.redlineRpm) {
        this.rpm = spec.redlineRpm;
      }

      this.pushWorkletState();
    } else {
      // Spin down to 0
      this.rpm = Math.max(0, this.rpm - dt * 2400);
    }

    const vris = computeVrisState(this.rpm, this.params);
    const firingFreqHz = this.rpm / 20;
    const halfOrderHz = this.rpm / 40;

    // Physical manifold vacuum proxy (inHg): high (~19 inHg) at closed throttle, near 0 at WOT
    const vacBase = 19.8 * (1.0 - Math.pow(this.throttle, 0.72)) + (this.rpm > 2000 ? 1.8 * (1 - this.throttle) : 0);
    const manifoldVacuumInHg = this.running ? Math.max(0.4, Math.min(23.5, vacBase)) : 0;

    // Cylinder peak pressure proxy (bar)
    const compScale = this.params.compressionRatio / 9.2;
    const cylinderPressureBar = this.running
      ? (18 + this.throttle * 46 + this.tipInBoost * 16) * compScale
      : 0;

    const telemetry: EngineTelemetry = {
      running: this.running,
      rpm: this.rpm,
      throttle: this.throttle,
      tipInBoost: this.tipInBoost,
      crankDeg: this.crankDeg,
      activeCylinder: this.activeCylinder,
      manifoldVacuumInHg,
      cylinderPressureBar,
      firingFreqHz,
      halfOrderHz,
      limiterActive: this.limiterActive,
      vris,
    };

    if (this.onTelemetry) {
      this.onTelemetry(telemetry);
    }
    return telemetry;
  }
}
