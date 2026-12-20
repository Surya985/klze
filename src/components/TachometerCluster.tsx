import React from 'react';
import { EngineParams, EngineTelemetry, VARIANT_SPECS } from '../types/engine';

interface TachometerClusterProps {
  telemetry: EngineTelemetry;
  params: EngineParams;
}

const MIN_ANGLE = -135;
const MAX_ANGLE = 135;
const MAX_RPM = 11000;

function rpmToAngle(rpm: number): number {
  const clamped = Math.max(0, Math.min(rpm, MAX_RPM));
  return MIN_ANGLE + (clamped / MAX_RPM) * (MAX_ANGLE - MIN_ANGLE);
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export const TachometerCluster: React.FC<TachometerClusterProps> = ({ telemetry, params }) => {
  const spec = VARIANT_SPECS[params.variant];
  const needleAngle = rpmToAngle(telemetry.rpm);
  const redlineAngle = rpmToAngle(spec.redlineRpm);
  const fuelCutAngle = rpmToAngle(spec.fuelCutRpm);
  const vris1Angle = rpmToAngle(spec.vrisOpen1);
  const vris2Angle = rpmToAngle(spec.vrisOpen2);
  const vrisCloseAngle = rpmToAngle(spec.vrisCloseTop);

  // Auxiliary mini-pod calculations
  const vacRatio = Math.max(0, Math.min(1, telemetry.manifoldVacuumInHg / 24));
  const vacAngle = -125 + vacRatio * 250;
  const pressRatio = Math.max(0, Math.min(1, telemetry.cylinderPressureBar / 95));
  const pressAngle = -125 + pressRatio * 250;

  const isRedline = telemetry.rpm >= spec.redlineRpm;
  const ticks: React.ReactNode[] = [];
  for (let i = 0; i <= 22; i++) {
    const val = i * 500;
    const isMajor = i % 2 === 0;
    const ang = rpmToAngle(val);
    const outer = polarToCartesian(200, 200, 162, ang);
    const inner = polarToCartesian(200, 200, isMajor ? 140 : 151, ang);
    const labelPos = polarToCartesian(200, 200, 120, ang);
    const tickColor = val >= spec.redlineRpm ? '#EF4444' : isMajor ? '#E8ECF2' : '#586272';
    ticks.push(
      <g key={val}>
        <line
          x1={outer.x}
          y1={outer.y}
          x2={inner.x}
          y2={inner.y}
          stroke={tickColor}
          strokeWidth={isMajor ? 3 : 1.5}
          strokeLinecap="round"
        />
        {isMajor && (
          <text
            x={labelPos.x}
            y={labelPos.y + 6}
            textAnchor="middle"
            fill={val >= spec.redlineRpm ? '#F87171' : '#D4DAE3'}
            fontSize="21"
            fontWeight="700"
            fontFamily="Barlow Condensed, sans-serif"
          >
            {val / 1000}
          </text>
        )}
      </g>
    );
  }

  return (
    <div className="relative flex flex-col lg:flex-row items-center justify-center gap-6 lg:gap-8 w-full py-2">
      {/* Left Auxiliary Pods (echoing the blue A-pillar gauges in the reference cockpit) */}
      <div className="flex lg:flex-col items-center gap-4 shrink-0 order-2 lg:order-1">
        {/* Manifold Vacuum Pod */}
        <div className="flex flex-col items-center">
          <svg viewBox="0 0 130 130" className="w-28 h-28 md:w-32 md:h-32">
            <circle cx="65" cy="65" r="59" fill="#0D1015" stroke="#222B36" strokeWidth="2.5" />
            <circle cx="65" cy="65" r="53" fill="none" stroke="#1E3A5F" strokeWidth="1" opacity="0.6" />
            <path
              d={describeArc(65, 65, 44, -125, 125)}
              fill="none"
              stroke="#1E2733"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <path
              d={describeArc(65, 65, 44, -125, vacAngle)}
              fill="none"
              stroke="#38BDF8"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <g transform={`rotate(${vacAngle} 65 65)`}>
              <line x1="65" y1="65" x2="65" y2="25" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" />
            </g>
            <circle cx="65" cy="65" r="6" fill="#18202B" stroke="#38BDF8" strokeWidth="1.5" />
            <text
              x="65"
              y="91"
              textAnchor="middle"
              fill="#E8ECF2"
              fontSize="16"
              fontWeight="600"
              fontFamily="IBM Plex Mono, monospace"
            >
              {telemetry.manifoldVacuumInHg.toFixed(1)}
            </text>
            <text
              x="65"
              y="104"
              textAnchor="middle"
              fill="#7C8798"
              fontSize="8.5"
              fontFamily="IBM Plex Mono, monospace"
            >
              inHg VAC
            </text>
          </svg>
        </div>

        {/* Peak Cylinder Pressure Pod */}
        <div className="flex flex-col items-center">
          <svg viewBox="0 0 130 130" className="w-28 h-28 md:w-32 md:h-32">
            <circle cx="65" cy="65" r="59" fill="#0D1015" stroke="#222B36" strokeWidth="2.5" />
            <circle cx="65" cy="65" r="53" fill="none" stroke="#1E3A5F" strokeWidth="1" opacity="0.6" />
            <path
              d={describeArc(65, 65, 44, -125, 125)}
              fill="none"
              stroke="#1E2733"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <path
              d={describeArc(65, 65, 44, -125, pressAngle)}
              fill="none"
              stroke={telemetry.tipInBoost > 0.25 ? '#F59E0B' : '#38BDF8'}
              strokeWidth="5"
              strokeLinecap="round"
            />
            <g transform={`rotate(${pressAngle} 65 65)`}>
              <line
                x1="65"
                y1="65"
                x2="65"
                y2="25"
                stroke={telemetry.tipInBoost > 0.25 ? '#FBBF24' : '#38BDF8'}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </g>
            <circle cx="65" cy="65" r="6" fill="#18202B" stroke="#38BDF8" strokeWidth="1.5" />
            <text
              x="65"
              y="91"
              textAnchor="middle"
              fill="#E8ECF2"
              fontSize="16"
              fontWeight="600"
              fontFamily="IBM Plex Mono, monospace"
            >
              {telemetry.cylinderPressureBar.toFixed(0)}
            </text>
            <text
              x="65"
              y="104"
              textAnchor="middle"
              fill="#7C8798"
              fontSize="8.5"
              fontFamily="IBM Plex Mono, monospace"
            >
              BAR PEAK
            </text>
          </svg>
        </div>
      </div>

      {/* Main Center Analog Tachometer */}
      <div className="relative flex flex-col items-center order-1 lg:order-2">
        <svg viewBox="0 0 400 400" className="w-[300px] h-[300px] sm:w-[350px] sm:h-[350px] md:w-[380px] md:h-[380px] select-none">
          <defs>
            <radialGradient id="dialBg" cx="50%" cy="45%" r="55%">
              <stop offset="0%" stopColor="#171B22" />
              <stop offset="72%" stopColor="#0D1014" />
              <stop offset="100%" stopColor="#080A0D" />
            </radialGradient>
            <filter id="needleGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Outer Bezel */}
          <circle cx="200" cy="200" r="192" fill="#0B0E12" stroke={isRedline ? '#7F1D1D' : '#252C37'} strokeWidth="4" />
          <circle cx="200" cy="200" r="181" fill="url(#dialBg)" stroke="#1B212A" strokeWidth="1.5" />

          {/* Subtle VRIS operating band arc */}
          <path
            d={describeArc(200, 200, 171, vris1Angle, vris2Angle)}
            fill="none"
            stroke="#0EA5E9"
            strokeWidth="3.5"
            opacity="0.55"
          />
          <path
            d={describeArc(200, 200, 171, vris2Angle, vrisCloseAngle)}
            fill="none"
            stroke="#F59E0B"
            strokeWidth="3.5"
            opacity="0.7"
          />

          {/* Redline Zone Arc */}
          <path
            d={describeArc(200, 200, 162, redlineAngle, MAX_ANGLE)}
            fill="none"
            stroke="#DC2626"
            strokeWidth="8"
            opacity="0.82"
          />
          {/* Fuel Cut tick */}
          {(() => {
            const fcOuter = polarToCartesian(200, 200, 175, fuelCutAngle);
            const fcInner = polarToCartesian(200, 200, 152, fuelCutAngle);
            return (
              <line
                x1={fcOuter.x}
                y1={fcOuter.y}
                x2={fcInner.x}
                y2={fcInner.y}
                stroke="#FCA5A5"
                strokeWidth="2.5"
              />
            );
          })()}

          {/* Active swept amber arc */}
          {telemetry.rpm > 50 && (
            <path
              d={describeArc(200, 200, 156, MIN_ANGLE, needleAngle)}
              fill="none"
              stroke={isRedline ? '#EF4444' : '#F59E0B'}
              strokeWidth="4"
              opacity="0.32"
              strokeLinecap="round"
            />
          )}

          {/* Tick Marks & Numbers */}
          {ticks}

          {/* Dial Caption */}
          <text
            x="200"
            y="148"
            textAnchor="middle"
            fill="#8D98A8"
            fontSize="12"
            fontFamily="IBM Plex Mono, monospace"
            letterSpacing="1.6"
          >
            {params.variant} · 60° V6
          </text>
          <text
            x="200"
            y="164"
            textAnchor="middle"
            fill="#5F6A7A"
            fontSize="10"
            fontFamily="IBM Plex Mono, monospace"
          >
            ×1000 r/min
          </text>

          {/* Shift / Limiter indicator */}
          <text
            x="200"
            y="296"
            textAnchor="middle"
            fill={telemetry.limiterActive ? '#EF4444' : isRedline ? '#F87171' : '#586272'}
            fontSize="11"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
            letterSpacing="1.4"
          >
            {telemetry.limiterActive ? 'FUEL CUT' : isRedline ? 'REDLINE' : 'NEUTRAL'}
          </text>

          {/* Glowing Needle */}
          <g
            transform={`rotate(${needleAngle} 200 200)`}
            filter="url(#needleGlow)"
          >
            <polygon
              points="196.2,226 203.8,226 201.3,52 198.7,52"
              fill={isRedline ? '#EF4444' : '#F97316'}
            />
            <polygon
              points="199.1,210 200.9,210 200.4,56 199.6,56"
              fill="#FDE68A"
              opacity="0.85"
            />
          </g>

          {/* Needle Cap */}
          <circle cx="200" cy="200" r="22" fill="#14181F" stroke="#2D3542" strokeWidth="2.5" />
          <circle cx="200" cy="200" r="11" fill="#0B0E12" stroke={isRedline ? '#EF4444' : '#F59E0B'} strokeWidth="1.5" opacity="0.85" />

          {/* Digital RPM Cluster Box (echoing the red glowing LED digits in the video) */}
          <rect x="134" y="232" width="132" height="44" rx="5" fill="#07080A" stroke="#232934" strokeWidth="1.5" />
          <text
            x="200"
            y="262"
            textAnchor="middle"
            fill={telemetry.running ? (isRedline ? '#F87171' : '#F59E0B') : '#3D4552'}
            fontSize="28"
            fontWeight="600"
            fontFamily="IBM Plex Mono, monospace"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {Math.round(telemetry.rpm).toString().padStart(4, '0')}
          </text>
        </svg>
      </div>

      {/* Right Readout Column: Firing Acoustics & VRIS Stage */}
      <div className="flex flex-row lg:flex-col justify-between gap-4 lg:gap-5 w-full lg:w-44 shrink-0 order-3 px-2 lg:px-0">
        <div className="border-t border-[#222831] pt-2.5">
          <div className="text-[11px] text-[#7D8796] tracking-wide">Firing frequency</div>
          <div className="font-mono text-2xl font-semibold text-[#E8ECF2] tabular-nums leading-tight mt-0.5">
            {telemetry.firingFreqHz.toFixed(1)}
            <span className="text-xs text-[#7D8796] ml-1">Hz</span>
          </div>
          <div className="text-[11px] text-[#6D7787] font-mono tabular-nums mt-0.5">
            0.5x bank: {telemetry.halfOrderHz.toFixed(1)} Hz
          </div>
        </div>

        <div className="border-t border-[#222831] pt-2.5">
          <div className="text-[11px] text-[#7D8796] tracking-wide">VRIS intake path</div>
          <div
            className={`text-sm font-semibold mt-1 ${
              telemetry.vris.stageCode === 'stage2'
                ? 'text-amber-400'
                : telemetry.vris.stageCode === 'stage1'
                ? 'text-sky-400'
                : 'text-[#CBD3DE]'
            }`}
          >
            {telemetry.vris.stageLabel}
          </div>
          <div className="text-[11px] text-[#6D7787] font-mono tabular-nums mt-0.5">
            Cavity: {telemetry.vris.resonantHz} Hz
          </div>
        </div>

        <div className="border-t border-[#222831] pt-2.5">
          <div className="text-[11px] text-[#7D8796] tracking-wide">Compression</div>
          <div className="font-mono text-xl font-semibold text-[#E8ECF2] tabular-nums leading-tight mt-0.5">
            {params.compressionRatio.toFixed(1)}:1
          </div>
          <div className="text-[11px] text-[#6D7787] mt-0.5">
            2,497 cc · 84.5 × 74.2 mm
          </div>
        </div>
      </div>
    </div>
  );
};
