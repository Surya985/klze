import React from 'react';
import { EngineParams, EngineTelemetry, FIRING_SEQUENCE } from '../types/engine';

interface V6EngineDiagramProps {
  telemetry: EngineTelemetry;
  params: EngineParams;
}

export const V6EngineDiagram: React.FC<V6EngineDiagramProps> = ({ telemetry, params }) => {
  const rearCylinders = [1, 3, 5];
  const frontCylinders = [2, 4, 6];
  const active = telemetry.running ? telemetry.activeCylinder : -1;
  const activeInfo = FIRING_SEQUENCE.find((f) => f.cylinder === active);
  const pulsePeriodMs = telemetry.rpm > 100 ? 20000 / telemetry.rpm : 0;
  const offsetRatio = pulsePeriodMs > 0 ? params.downpipeOffsetMs / pulsePeriodMs : 0;

  // Approximate arrival gap asymmetry caused by unequal front/rear downpipe length
  const shortGapMs = pulsePeriodMs > 0 ? Math.max(0.4, pulsePeriodMs - params.downpipeOffsetMs) : 0;
  const longGapMs = pulsePeriodMs > 0 ? pulsePeriodMs + params.downpipeOffsetMs : 0;

  return (
    <div className="w-full">
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#E8ECF2]">
          60° V6 Firing &amp; Unequal Downpipe Routing
        </h3>
        <span className="text-xs font-mono text-[#7D8796] tabular-nums">
          1-2-3-4-5-6 · Δ {params.downpipeOffsetMs.toFixed(1)} ms
        </span>
      </div>

      <svg viewBox="0 0 540 240" className="w-full h-auto bg-[#0D1015] border border-[#222831] rounded-lg">
        {/* Subtle grid lines */}
        <line x1="20" y1="68" x2="520" y2="68" stroke="#19202A" strokeWidth="1" strokeDasharray="3 4" />
        <line x1="20" y1="158" x2="520" y2="158" stroke="#19202A" strokeWidth="1" strokeDasharray="3 4" />

        {/* VRIS Dual-Shutter Intake Plenum Bar */}
        <g>
          <rect x="40" y="14" width="215" height="24" rx="4" fill="#131820" stroke="#28313E" strokeWidth="1" />
          <text x="50" y="30" fill="#8B95A5" fontSize="10" fontFamily="IBM Plex Mono, monospace">
            VRIS
          </text>
          {/* Shutter 1 */}
          <rect
            x="92"
            y="18"
            width="68"
            height="16"
            rx="2"
            fill={telemetry.vris.shutter1Open ? 'rgba(56, 189, 248, 0.2)' : '#1C222B'}
            stroke={telemetry.vris.shutter1Open ? '#38BDF8' : '#323C4A'}
            strokeWidth="1"
          />
          <text
            x="126"
            y="29.5"
            textAnchor="middle"
            fill={telemetry.vris.shutter1Open ? '#7DD3FC' : '#7D8796'}
            fontSize="9"
            fontFamily="IBM Plex Mono, monospace"
          >
            #1 {telemetry.vris.shutter1Open ? 'OPEN' : 'SHUT'}
          </text>
          {/* Shutter 2 */}
          <rect
            x="168"
            y="18"
            width="76"
            height="16"
            rx="2"
            fill={telemetry.vris.shutter2Open ? 'rgba(245, 158, 11, 0.2)' : '#1C222B'}
            stroke={telemetry.vris.shutter2Open ? '#F59E0B' : '#323C4A'}
            strokeWidth="1"
          />
          <text
            x="206"
            y="29.5"
            textAnchor="middle"
            fill={telemetry.vris.shutter2Open ? '#FCD34D' : '#7D8796'}
            fontSize="9"
            fontFamily="IBM Plex Mono, monospace"
          >
            #2 {telemetry.vris.shutter2Open ? 'OPEN' : 'SHUT'}
          </text>
        </g>

        {/* Rear Firewall Bank (1-3-5) */}
        <text x="40" y="58" fill="#8B95A5" fontSize="10" fontFamily="IBM Plex Mono, monospace">
          REAR BANK (FIREWALL)
        </text>
        {rearCylinders.map((cyl, idx) => {
          const cx = 78 + idx * 66;
          const isFiring = active === cyl;
          return (
            <g key={cyl}>
              <circle
                cx={cx}
                cy="90"
                r="22"
                fill={isFiring ? 'rgba(245, 158, 11, 0.28)' : '#141921'}
                stroke={isFiring ? '#F59E0B' : '#2C3542'}
                strokeWidth={isFiring ? 2.5 : 1.5}
              />
              <text
                x={cx}
                y="95"
                textAnchor="middle"
                fill={isFiring ? '#FEF3C7' : '#B8C1CE'}
                fontSize="14"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                {cyl}
              </text>
              {/* Short direct drop runner */}
              <path
                d={`M ${cx + 22} 90 L 296 90`}
                stroke={activeInfo?.bank === 'rear' ? '#F59E0B' : '#323B48'}
                strokeWidth="3"
                opacity={idx === 2 ? 0.9 : 0.35}
                fill="none"
              />
            </g>
          );
        })}

        {/* Front Radiator Bank (2-4-6) */}
        <text x="40" y="140" fill="#8B95A5" fontSize="10" fontFamily="IBM Plex Mono, monospace">
          FRONT BANK (RADIATOR · UNDER OIL PAN)
        </text>
        {frontCylinders.map((cyl, idx) => {
          const cx = 78 + idx * 66;
          const isFiring = active === cyl;
          return (
            <g key={cyl}>
              <circle
                cx={cx}
                cy="172"
                r="22"
                fill={isFiring ? 'rgba(56, 189, 248, 0.24)' : '#141921'}
                stroke={isFiring ? '#38BDF8' : '#2C3542'}
                strokeWidth={isFiring ? 2.5 : 1.5}
              />
              <text
                x={cx}
                y="177"
                textAnchor="middle"
                fill={isFiring ? '#E0F2FE' : '#B8C1CE'}
                fontSize="14"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                {cyl}
              </text>
            </g>
          );
        })}

        {/* Unequal-length exhaust routing into Y-merge */}
        {/* Rear direct downpipe */}
        <path
          d="M 232 90 L 320 90 Q 345 90 360 124"
          stroke={activeInfo?.bank === 'rear' ? '#F59E0B' : '#404B5B'}
          strokeWidth="6"
          fill="none"
          strokeLinecap="round"
        />
        <text x="276" y="80" textAnchor="middle" fill="#8B95A5" fontSize="9" fontFamily="IBM Plex Mono, monospace">
          SHORT
        </text>

        {/* Front longer curved downpipe (under oil pan) */}
        <path
          d="M 232 172 L 260 172 Q 285 172 285 198 Q 285 212 318 212 Q 348 212 356 172 L 360 138"
          stroke={activeInfo?.bank === 'front' ? '#38BDF8' : '#404B5B'}
          strokeWidth="6"
          fill="none"
          strokeLinecap="round"
        />
        <text x="315" y="227" textAnchor="middle" fill="#8B95A5" fontSize="9" fontFamily="IBM Plex Mono, monospace">
          +{params.downpipeOffsetMs.toFixed(1)} ms PATH
        </text>

        {/* Y-Merge Collector & Straight Pipe */}
        <circle
          cx="362"
          cy="131"
          r={10 + (1 - params.mergeSharpness) * 7}
          fill="#151A22"
          stroke={telemetry.tipInBoost > 0.2 ? '#F59E0B' : '#586475'}
          strokeWidth="2"
        />
        <text x="362" y="106" textAnchor="middle" fill="#8B95A5" fontSize="9" fontFamily="IBM Plex Mono, monospace">
          {params.mergeSharpness > 0.55 ? 'SHARP Y' : 'WIDE Y'}
        </text>

        {/* Straight pipe exit with diameter scaled visually */}
        <line
          x1="372"
          y1="131"
          x2="512"
          y2="131"
          stroke={
            params.pipeMaterial === 'titanium'
              ? '#93C5FD'
              : params.pipeMaterial === 'stainless'
              ? '#D4DAE3'
              : '#9CA3AF'
          }
          strokeWidth={5 + ((params.pipeDiameterMm - 45) / 31) * 9}
          strokeLinecap="round"
          opacity="0.78"
        />
        <text x="444" y="114" textAnchor="middle" fill="#8B95A5" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
          {params.pipeDiameterMm} mm {params.pipeMaterial.replace('_', ' ')}
        </text>
        <text x="444" y="154" textAnchor="middle" fill="#6D7787" fontSize="9" fontFamily="IBM Plex Mono, monospace">
          Straight · no cat/muffler
        </text>

        {/* Moving pulse dots along rear & front paths */}
        {telemetry.running && (
          <>
            <circle
              cx={362 + ((telemetry.crankDeg % 120) / 120) * 145}
              cy="131"
              r={4 + telemetry.throttle * 4 + telemetry.tipInBoost * 3}
              fill={telemetry.tipInBoost > 0.25 ? '#FDE68A' : '#F59E0B'}
              opacity={0.85 - ((telemetry.crankDeg % 120) / 120) * 0.65}
            />
          </>
        )}
      </svg>

      {/* Pulse Pairing Readout */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mt-2.5 text-xs text-[#8B95A5]">
        <span>
          Pulse pairing at {Math.round(telemetry.rpm)} RPM:{' '}
          <span className="font-mono text-[#E8ECF2] tabular-nums">
            {telemetry.running ? `${shortGapMs.toFixed(1)} ms / ${longGapMs.toFixed(1)} ms` : '—'}
          </span>
        </span>
        <span className="text-[#7D8796]">
          {telemetry.rpm < 4000 && offsetRatio > 0.14
            ? 'Choppy paired growl (below 4,000 RPM)'
            : 'Blended high-RPM howl'}
        </span>
      </div>
    </div>
  );
};
