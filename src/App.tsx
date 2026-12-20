import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Power } from 'lucide-react';
import { KLV6AudioEngine } from './audio/klEngineAudio';
import { TachometerCluster } from './components/TachometerCluster';
import { V6EngineDiagram } from './components/V6EngineDiagram';
import { SpectrumAnalyzer } from './components/SpectrumAnalyzer';
import { AcousticControls } from './components/AcousticControls';
import { ReferenceVideoPanel } from './components/ReferenceVideoPanel';
import {
  DEFAULT_PARAMS,
  EngineParams,
  EngineTelemetry,
  EngineVariant,
  VARIANT_SPECS,
  VIDEO_THROTTLE_KEYFRAMES,
  computeVrisState,
} from './types/engine';

function interpolateKeyframes(
  frames: Array<{ t: number; throttle: number }>,
  tSec: number
): number {
  if (tSec <= frames[0].t) return frames[0].throttle;
  const last = frames[frames.length - 1];
  if (tSec >= last.t) return last.throttle;
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (tSec >= a.t && tSec <= b.t) {
      const f = (tSec - a.t) / Math.max(0.001, b.t - a.t);
      return a.throttle + (b.throttle - a.throttle) * f;
    }
  }
  return 0;
}

const INITIAL_TELEMETRY: EngineTelemetry = {
  running: false,
  rpm: 0,
  throttle: 0,
  tipInBoost: 0,
  crankDeg: 0,
  activeCylinder: 1,
  manifoldVacuumInHg: 0,
  cylinderPressureBar: 0,
  firingFreqHz: 0,
  halfOrderHz: 0,
  limiterActive: false,
  vris: computeVrisState(0, DEFAULT_PARAMS),
};

export default function App() {
  const [params, setParams] = useState<EngineParams>(DEFAULT_PARAMS);
  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);
  const [throttleUi, setThrottleUi] = useState<number>(0);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const engineRef = useRef<KLV6AudioEngine | null>(null);
  const paramsRef = useRef<EngineParams>(DEFAULT_PARAMS);
  const keyRevRef = useRef<boolean>(false);
  const isDraggingPedalRef = useRef<boolean>(false);
  const activeSequenceRef = useRef<{
    startMs: number;
    durationSec: number;
    frames: Array<{ t: number; throttle: number }>;
    isVideo: boolean;
  } | null>(null);

  // Keep params ref synced for RAF loop
  useEffect(() => {
    paramsRef.current = params;
    engineRef.current?.updateParams(params);
  }, [params]);

  // Initialize engine & RAF simulation loop
  useEffect(() => {
    const engine = new KLV6AudioEngine(paramsRef.current);
    engineRef.current = engine;

    let rafId = 0;
    let lastUiUpdate = 0;

    const loop = (nowMs: number) => {
      // Drive scripted throttle sequences (video replay / quick blips)
      const seq = activeSequenceRef.current;
      if (seq && engine.isRunning()) {
        const elapsedSec = (nowMs - seq.startMs) / 1000;
        if (elapsedSec >= seq.durationSec) {
          activeSequenceRef.current = null;
          setIsReplaying(false);
          engine.setThrottle(0);
          setThrottleUi(0);
        } else {
          const thr = interpolateKeyframes(seq.frames, elapsedSec);
          engine.setThrottle(thr);
          setThrottleUi(Math.round(thr * 100));
        }
      } else if (keyRevRef.current && engine.isRunning()) {
        const nextThr = Math.min(1, engine.getThrottle() + 0.06);
        engine.setThrottle(nextThr);
        setThrottleUi(Math.round(nextThr * 100));
      } else if (!isDraggingPedalRef.current && paramsRef.current.springReturn && engine.getThrottle() > 0) {
        const nextThr = Math.max(0, engine.getThrottle() - 0.085);
        engine.setThrottle(nextThr);
        setThrottleUi(Math.round(nextThr * 100));
      }

      const t = engine.step(nowMs);
      // Update React state at ~30fps to keep SVG gauges silky and CPU light
      if (nowMs - lastUiUpdate >= 30) {
        setTelemetry(t);
        lastUiUpdate = nowMs;
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keyboard throttle support (Space or ArrowUp)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        activeSequenceRef.current = null;
        setIsReplaying(false);
        keyRevRef.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        keyRevRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const ensureEngineStarted = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return false;
    if (!engine.isRunning()) {
      try {
        setAudioError(null);
        await engine.start();
        return true;
      } catch {
        setAudioError('Could not initialize audio output. Click Start Engine again to enable sound.');
        return false;
      }
    }
    return true;
  }, []);

  const handleToggleEngine = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.isRunning()) {
      activeSequenceRef.current = null;
      setIsReplaying(false);
      keyRevRef.current = false;
      engine.stop();
      setThrottleUi(0);
    } else {
      await ensureEngineStarted();
    }
  }, [ensureEngineStarted]);

  const handleThrottleInput = async (pct: number) => {
    activeSequenceRef.current = null;
    setIsReplaying(false);
    setThrottleUi(pct);
    const engine = engineRef.current;
    if (!engine) return;
    if (!engine.isRunning() && pct > 2) {
      await ensureEngineStarted();
    }
    engine.setThrottle(pct / 100);
  };

  const handlePedalRelease = () => {
    isDraggingPedalRef.current = false;
  };

  const runSequence = useCallback(
    async (frames: Array<{ t: number; throttle: number }>, isVideo = false) => {
      const ok = await ensureEngineStarted();
      if (!ok) return;
      const durationSec = frames[frames.length - 1].t;
      activeSequenceRef.current = {
        startMs: performance.now(),
        durationSec,
        frames,
        isVideo,
      };
      setIsReplaying(isVideo);
    },
    [ensureEngineStarted]
  );

  const stopSequence = useCallback(() => {
    activeSequenceRef.current = null;
    setIsReplaying(false);
    engineRef.current?.setThrottle(0);
    setThrottleUi(0);
  }, []);

  const handleParamsPatch = useCallback((patch: Partial<EngineParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleVariantChange = useCallback((variant: EngineVariant) => {
    const spec = VARIANT_SPECS[variant];
    setParams((prev) => ({
      ...prev,
      variant,
      compressionRatio: spec.defaultCr,
      idleRpm: variant === 'KL-ZE' ? 1400 : 1250,
    }));
  }, []);

  const handleReset = useCallback(() => {
    setParams(DEFAULT_PARAMS);
  }, []);

  const isRunning = telemetry.running;

  return (
    <div className="min-h-screen bg-[#090B0E] text-[#E8ECF2] flex flex-col">
      {/* Top Navigation Bar: strict 3-zone contract */}
      <header className="sticky top-0 z-30 bg-[#090B0E]/92 backdrop-blur-md border-b border-[#1B2029]">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#cockpit"
            className="font-display text-xl font-bold tracking-wide text-[#E8ECF2] whitespace-nowrap shrink-0"
          >
            KL-V6 Simulator
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#9AA5B4]">
            <a href="#cockpit" className="hover:text-[#E8ECF2] transition-colors whitespace-nowrap shrink-0">
              Cockpit
            </a>
            <a href="#acoustics" className="hover:text-[#E8ECF2] transition-colors whitespace-nowrap shrink-0">
              Acoustics
            </a>
            <a href="#vris" className="hover:text-[#E8ECF2] transition-colors whitespace-nowrap shrink-0">
              VRIS &amp; Flow
            </a>
            <a href="#reference" className="hover:text-[#E8ECF2] transition-colors whitespace-nowrap shrink-0">
              Reference
            </a>
          </nav>

          <button
            type="button"
            onClick={handleToggleEngine}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isRunning
                ? 'bg-[#1D2430] text-[#E8ECF2] border border-[#323C4C] hover:bg-[#262F3F]'
                : 'bg-amber-500 text-[#090B0E] hover:bg-amber-400'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {isRunning ? 'Stop Engine' : 'Start Engine'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-5 sm:px-8 py-8 space-y-12">
        {/* Hero Cockpit Stage */}
        <section id="cockpit" className="space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-wide text-[#E8ECF2] text-balance">
                Mazda KL-Series 60° V6 Acoustic Simulator
              </h1>
              <p className="text-sm text-[#8B95A5] mt-1.5 max-w-2xl">
                Real-time crank-angle synthesis modeling unequal front/rear downpipes, 2,497 cc blowdown transients, straight-pipe standing waves, and staged VRIS intake resonance.
              </p>
            </div>
            <div className="text-xs text-[#7D8796] flex items-center gap-2 whitespace-nowrap shrink-0">
              <span>{params.variant}</span>
              <span aria-hidden="true">·</span>
              <span>{params.compressionRatio.toFixed(1)}:1 CR</span>
              <span aria-hidden="true">·</span>
              <span>Hold Space to rev</span>
            </div>
          </div>

          {audioError && (
            <div className="px-4 py-3 rounded-md border border-red-900/60 bg-red-950/40 text-sm text-red-200">
              {audioError}
            </div>
          )}

          {/* Main Tachometer Cluster */}
          <div className="bg-[#10141B] border border-[#222831] rounded-xl px-4 sm:px-8 py-6">
            <TachometerCluster telemetry={telemetry} params={params} />

            {/* Accelerator Pedal Control Bar */}
            <div className="mt-6 pt-6 border-t border-[#1E242D] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-baseline gap-3">
                  <label htmlFor="accelerator" className="text-sm font-semibold text-[#E8ECF2]">
                    Accelerator Pedal
                  </label>
                  <span className="font-mono text-lg font-semibold text-amber-400 tabular-nums">
                    {throttleUi}%
                  </span>
                </div>

                {/* Output & Mic Toggles */}
                <div className="flex flex-wrap items-center gap-5">
                  <label className="inline-flex items-center gap-2 text-xs text-[#9AA5B4] cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={params.springReturn}
                      onChange={(e) => handleParamsPatch({ springReturn: e.target.checked })}
                      className="accent-amber-500 w-3.5 h-3.5"
                    />
                    Spring return
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs text-[#9AA5B4] cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={params.cabinMicMode}
                      onChange={(e) => handleParamsPatch({ cabinMicMode: e.target.checked })}
                      className="accent-amber-500 w-3.5 h-3.5"
                    />
                    Interior cabin mic
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleParamsPatch({ masterVolume: params.masterVolume > 0 ? 0 : 0.78 })
                      }
                      aria-label={params.masterVolume > 0 ? 'Mute audio' : 'Unmute audio'}
                      className="text-[#9AA5B4] hover:text-[#E8ECF2] transition-colors cursor-pointer"
                    >
                      {params.masterVolume > 0 ? (
                        <Volume2 className="w-4 h-4" />
                      ) : (
                        <VolumeX className="w-4 h-4 text-red-400" />
                      )}
                    </button>
                    <input
                      type="range"
                      aria-label="Master volume"
                      min={0}
                      max={1}
                      step={0.02}
                      value={params.masterVolume}
                      onChange={(e) => handleParamsPatch({ masterVolume: parseFloat(e.target.value) })}
                      className="sim-slider w-24"
                    />
                  </div>
                </div>
              </div>

              {/* Main Accelerator Slider */}
              <div className="relative pt-1 pb-1">
                <input
                  id="accelerator"
                  type="range"
                  className="throttle-slider w-full"
                  min={0}
                  max={100}
                  step={1}
                  value={throttleUi}
                  onPointerDown={() => {
                    isDraggingPedalRef.current = true;
                  }}
                  onPointerUp={handlePedalRelease}
                  onPointerCancel={handlePedalRelease}
                  onMouseUp={handlePedalRelease}
                  onTouchEnd={handlePedalRelease}
                  onChange={(e) => handleThrottleInput(parseInt(e.target.value, 10))}
                />
                <div className="flex justify-between text-[11px] font-mono text-[#657082] mt-2">
                  <span>0% Idle</span>
                  <span>25% Tip-in</span>
                  <span>50% Half</span>
                  <span>75% Hard</span>
                  <span>100% WOT</span>
                </div>
              </div>

              {/* Quick Rev Actions */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    runSequence([
                      { t: 0, throttle: 0 },
                      { t: 0.14, throttle: 0.48 },
                      { t: 0.34, throttle: 0.46 },
                      { t: 0.48, throttle: 0 },
                      { t: 0.75, throttle: 0 },
                    ])
                  }
                  className="px-3.5 py-2 text-xs font-medium text-[#E8ECF2] bg-[#161C25] border border-[#26303D] rounded-md hover:border-amber-500/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Light Blip
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runSequence([
                      { t: 0, throttle: 0 },
                      { t: 0.25, throttle: 0.72 },
                      { t: 0.95, throttle: 0.78 },
                      { t: 1.25, throttle: 0 },
                      { t: 1.65, throttle: 0 },
                    ])
                  }
                  className="px-3.5 py-2 text-xs font-medium text-[#E8ECF2] bg-[#161C25] border border-[#26303D] rounded-md hover:border-amber-500/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mid Rev (VRIS)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runSequence([
                      { t: 0, throttle: 0 },
                      { t: 0.18, throttle: 0.98 },
                      { t: 2.2, throttle: 1.0 },
                      { t: 2.55, throttle: 0 },
                      { t: 3.0, throttle: 0 },
                    ])
                  }
                  className="px-3.5 py-2 text-xs font-medium text-[#E8ECF2] bg-[#161C25] border border-[#26303D] rounded-md hover:border-red-500/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Redline Pull
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isReplaying) stopSequence();
                    else runSequence(VIDEO_THROTTLE_KEYFRAMES, true);
                  }}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isReplaying
                      ? 'bg-red-600 text-white hover:bg-red-500'
                      : 'bg-sky-500/15 text-sky-300 border border-sky-500/40 hover:bg-sky-500/25'
                  }`}
                >
                  {isReplaying ? 'Stop Video Pattern' : 'Play Video Pattern (10.7s)'}
                </button>
              </div>
            </div>
          </div>

          {/* Side-by-Side Live Spectrum & V6 Diagram */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-6">
              <SpectrumAnalyzer engineRef={engineRef} running={isRunning} />
            </div>
            <div className="lg:col-span-6">
              <V6EngineDiagram telemetry={telemetry} params={params} />
            </div>
          </div>
        </section>

        {/* Full Parameter Control Deck */}
        <AcousticControls
          params={params}
          onChange={handleParamsPatch}
          onVariantChange={handleVariantChange}
          onReset={handleReset}
        />

        {/* Reference Video Comparison Section */}
        <ReferenceVideoPanel
          onReplayPattern={() => runSequence(VIDEO_THROTTLE_KEYFRAMES, true)}
          onStopPattern={stopSequence}
          isReplaying={isReplaying}
        />
      </main>

      <footer className="border-t border-[#1B2029] py-6 px-5 sm:px-8">
        <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-[#6D7787]">
          <span>KL-Series 60° V6 Acoustic Simulator · 2,497 cc (84.5 × 74.2 mm)</span>
          <span>Audio synthesized in real time via Web Audio AudioWorklet</span>
        </div>
      </footer>
    </div>
  );
}
