import React from 'react';
import { EngineParams, EngineVariant, PipeMaterial, VARIANT_SPECS, VrisMode } from '../types/engine';

interface AcousticControlsProps {
  params: EngineParams;
  onChange: (patch: Partial<EngineParams>) => void;
  onVariantChange: (variant: EngineVariant) => void;
  onReset: () => void;
}

interface SliderRowProps {
  id: string;
  label: string;
  valueText: string;
  description: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  id,
  label,
  valueText,
  description,
  min,
  max,
  step,
  value,
  onChange,
}) => (
  <div className="space-y-1.5">
    <div className="flex items-baseline justify-between gap-3">
      <label htmlFor={id} className="text-sm font-medium text-[#E8ECF2]">
        {label}
      </label>
      <span className="font-mono text-xs text-amber-400 tabular-nums whitespace-nowrap shrink-0">
        {valueText}
      </span>
    </div>
    <input
      id={id}
      type="range"
      className="sim-slider w-full"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
    <p className="text-xs text-[#7D8796] leading-relaxed">{description}</p>
  </div>
);

export const AcousticControls: React.FC<AcousticControlsProps> = ({
  params,
  onChange,
  onVariantChange,
  onReset,
}) => {
  const spec = VARIANT_SPECS[params.variant];

  return (
    <section id="acoustics" className="border-t border-[#1E242D] pt-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-display font-bold tracking-wide text-[#E8ECF2]">
            Engine &amp; Exhaust Tuning
          </h2>
          <p className="text-sm text-[#8B95A5] mt-1 max-w-2xl">
            Adjust cylinder geometry, unequal downpipe routing, straight-pipe acoustics, wall material damping, and VRIS shutter timing in real time.
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="px-4 py-2 text-xs font-medium text-[#D4DAE3] bg-[#141921] border border-[#262E3A] rounded-md hover:border-[#3A4556] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Reset to Video Match
        </button>
      </div>

      {/* 3-Column Clean Hairline Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8">
        {/* Column 1: Core Engine & Combustion */}
        <div className="space-y-6 border-t border-[#222831] pt-5">
          <div>
            <h3 className="text-base font-semibold text-[#E8ECF2]">
              01. Core Engine &amp; Combustion
            </h3>
            <p className="text-xs text-[#7D8796] mt-0.5">
              60° V6 · 2,497 cc · Firing order 1-2-3-4-5-6
            </p>
          </div>

          {/* Engine Spec Selector */}
          <div className="space-y-2">
            <div className="text-sm font-medium text-[#E8ECF2]">Engine specification</div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#11151C] border border-[#222831] rounded-md">
              {(['KL-ZE', 'KL-DE'] as EngineVariant[]).map((v) => {
                const active = params.variant === v;
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => onVariantChange(v)}
                    className={`py-2 px-3 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-amber-500 text-[#090B0E] font-semibold'
                        : 'text-[#9AA5B4] hover:text-[#E8ECF2]'
                    }`}
                  >
                    {v === 'KL-ZE' ? 'KL-ZE (10.0:1)' : 'KL-DE (9.2:1)'}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#7D8796]">{spec.description}</p>
          </div>

          <SliderRow
            id="compression"
            label="Compression ratio"
            valueText={`${params.compressionRatio.toFixed(1)}:1`}
            description="Higher compression raises peak cylinder pressure for a harder blowdown crack."
            min={8.8}
            max={11.0}
            step={0.1}
            value={params.compressionRatio}
            onChange={(v) => onChange({ compressionRatio: v })}
          />

          <SliderRow
            id="wobble"
            label="Cycle-to-cycle wobble"
            valueText={`${Math.round(params.combustionWobble * 100)}%`}
            description="Variation in air charge, fuel spray, and residual gas for organic low-RPM rumble."
            min={0}
            max={1}
            step={0.02}
            value={params.combustionWobble}
            onChange={(v) => onChange({ combustionWobble: v })}
          />

          <SliderRow
            id="idleRpm"
            label="Target idle speed"
            valueText={`${Math.round(params.idleRpm)} RPM`}
            description="Wider time spacing at low idle separates each exhaust blowdown hit."
            min={700}
            max={2000}
            step={10}
            value={params.idleRpm}
            onChange={(v) => onChange({ idleRpm: v })}
          />
        </div>

        {/* Column 2: Exhaust Routing & Merging */}
        <div className="space-y-6 border-t border-[#222831] pt-5">
          <div>
            <h3 className="text-base font-semibold text-[#E8ECF2]">
              02. Exhaust Routing &amp; Merging
            </h3>
            <p className="text-xs text-[#7D8796] mt-0.5">
              Transverse bay · Front bank routes under oil pan
            </p>
          </div>

          <SliderRow
            id="downpipeOffset"
            label="Front/rear bank offset"
            valueText={`${params.downpipeOffsetMs.toFixed(1)} ms`}
            description="Arrival delay between front and rear downpipes creates paired pulse growl below 4,000 RPM."
            min={0}
            max={8.0}
            step={0.1}
            value={params.downpipeOffsetMs}
            onChange={(v) => onChange({ downpipeOffsetMs: v })}
          />

          <SliderRow
            id="mergeSharpness"
            label="Y-merge angle sharpness"
            valueText={params.mergeSharpness > 0.65 ? `Shallow (${Math.round(params.mergeSharpness * 100)}%)` : params.mergeSharpness < 0.35 ? `Wide (${Math.round(params.mergeSharpness * 100)}%)` : `Balanced (${Math.round(params.mergeSharpness * 100)}%)`}
            description="Shallow Y-merge sharpens pulse edges; wider stubby collector adds hollow cavity tone."
            min={0}
            max={1}
            step={0.02}
            value={params.mergeSharpness}
            onChange={(v) => onChange({ mergeSharpness: v })}
          />

          <SliderRow
            id="primaryLength"
            label="Primary tube length"
            valueText={`${Math.round(params.primaryLength * 100)}%`}
            description="Longer primaries push pressure-wave weight downward into upper bass and low mids."
            min={0.75}
            max={1.35}
            step={0.01}
            value={params.primaryLength}
            onChange={(v) => onChange({ primaryLength: v })}
          />

          <SliderRow
            id="turbulenceRasp"
            label="Flow separation rasp"
            valueText={`${Math.round(params.turbulenceRasp * 100)}%`}
            description="Eddies from crush bends, tight turns, slip-joint steps, and rough weld beads."
            min={0}
            max={1}
            step={0.02}
            value={params.turbulenceRasp}
            onChange={(v) => onChange({ turbulenceRasp: v })}
          />
        </div>

        {/* Column 3: Pipe Material, Boundary & VRIS */}
        <div className="space-y-6 border-t border-[#222831] pt-5" id="vris">
          <div>
            <h3 className="text-base font-semibold text-[#E8ECF2]">
              03. Pipe Acoustics &amp; VRIS
            </h3>
            <p className="text-xs text-[#7D8796] mt-0.5">
              Straight pipe · Open-end standing waves
            </p>
          </div>

          <SliderRow
            id="pipeDiameter"
            label="Pipe diameter"
            valueText={`${params.pipeDiameterMm} mm (${(params.pipeDiameterMm / 25.4).toFixed(2)}")`}
            description="Mid-size keeps velocity high for crisp bark; oversized drops pitch and hollows out."
            min={45}
            max={76}
            step={1}
            value={params.pipeDiameterMm}
            onChange={(v) => onChange({ pipeDiameterMm: v })}
          />

          {/* Wall Material */}
          <div className="space-y-2">
            <div className="text-sm font-medium text-[#E8ECF2]">Wall thickness &amp; material</div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#11151C] border border-[#222831] rounded-md">
              {(
                [
                  { id: 'mild_steel', label: 'Mild Steel' },
                  { id: 'stainless', label: 'Stainless' },
                  { id: 'titanium', label: 'Titanium' },
                ] as Array<{ id: PipeMaterial; label: string }>
              ).map((m) => {
                const active = params.pipeMaterial === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChange({ pipeMaterial: m.id })}
                    className={`py-2 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#262F3D] text-white'
                        : 'text-[#8B95A5] hover:text-[#E8ECF2]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#7D8796]">
              Mild steel damps ringing warmly; thin stainless and titanium radiate metallic wall overtones.
            </p>
          </div>

          <SliderRow
            id="boundaryReflection"
            label="Asphalt &amp; cabin reflection"
            valueText={`${Math.round(params.boundaryReflection * 100)}%`}
            description="Low-frequency boundary reinforcement off pavement, rear bumper, and interior cabin."
            min={0}
            max={1}
            step={0.02}
            value={params.boundaryReflection}
            onChange={(v) => onChange({ boundaryReflection: v })}
          />

          {/* VRIS Shutter Override */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-medium text-[#E8ECF2]">VRIS shutter control</span>
              <span className="text-[11px] font-mono text-[#7D8796] tabular-nums">
                {spec.vrisOpen1} / {spec.vrisOpen2} / {spec.vrisCloseTop}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 bg-[#11151C] border border-[#222831] rounded-md">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'closed', label: 'Closed' },
                  { id: 'stage1', label: '#1 Open' },
                  { id: 'stage2', label: '#1+#2' },
                ] as Array<{ id: VrisMode; label: string }>
              ).map((mode) => {
                const active = params.vrisMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onChange({ vrisMode: mode.id })}
                    className={`py-2 px-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        : 'text-[#8B95A5] hover:text-[#E8ECF2] border border-transparent'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-[#7D8796]">
              Auto follows {params.variant} ECU points: opens #1 at {spec.vrisOpen1}, #2 at {spec.vrisOpen2}, closes both at {spec.vrisCloseTop} RPM.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
