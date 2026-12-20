import React, { useEffect, useRef } from 'react';
import { KLV6AudioEngine } from '../audio/klEngineAudio';
import { VIDEO_SPECTRAL_MARKERS } from '../types/engine';

interface SpectrumAnalyzerProps {
  engineRef: React.RefObject<KLV6AudioEngine | null>;
  running: boolean;
}

const MIN_HZ = 30;
const MAX_HZ = 4200;

function hzToX(hz: number, width: number): number {
  const norm = Math.log10(hz / MIN_HZ) / Math.log10(MAX_HZ / MIN_HZ);
  return norm * width;
}

export const SpectrumAnalyzer: React.FC<SpectrumAnalyzerProps> = ({ engineRef, running }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;

    const draw = () => {
      const canvas = canvasRef.current;
      const engine = engineRef.current;
      if (canvas && engine) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
          canvas.width = Math.round(rect.width * dpr);
          canvas.height = Math.round(rect.height * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          // Split canvas: top 66% FFT Spectrum, bottom 34% Time-Domain Pulse Wave
          const specH = h * 0.64;
          const waveTop = h * 0.72;
          const waveH = h * 0.24;

          // Subtle background grid
          ctx.fillStyle = '#0B0E12';
          ctx.fillRect(0, 0, w, h);

          ctx.strokeStyle = '#181E27';
          ctx.lineWidth = 1 * dpr;
          [50, 100, 200, 400, 800, 1600, 3200].forEach((hz) => {
            const x = hzToX(hz, w);
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, specH);
            ctx.stroke();

            ctx.fillStyle = '#5B6575';
            ctx.font = `${10 * dpr}px "IBM Plex Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.fillText(hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${hz}`, x, specH + 12 * dpr);
          });

          // Horizontal guide lines for spectrum
          for (let g = 1; g <= 3; g++) {
            const y = (specH / 4) * g;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          // Reference Video Peak Markers (dashed vertical lines)
          VIDEO_SPECTRAL_MARKERS.forEach((marker) => {
            const mx = hzToX(marker.hz, w);
            ctx.save();
            ctx.setLineDash([3 * dpr, 4 * dpr]);
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.38)';
            ctx.lineWidth = 1 * dpr;
            ctx.beginPath();
            ctx.moveTo(mx, 14 * dpr);
            ctx.lineTo(mx, specH);
            ctx.stroke();
            ctx.restore();

            ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
            ctx.font = `${9.5 * dpr}px "IBM Plex Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.fillText(marker.label, mx, 11 * dpr);
          });

          const { freq, time, sampleRate } = engine.getAnalyserData();
          const nyquist = sampleRate / 2;

          // Draw FFT curve
          if (running && freq.length > 0) {
            ctx.beginPath();
            ctx.moveTo(0, specH);
            const steps = Math.min(260, Math.floor(w / (2 * dpr)));
            for (let i = 0; i <= steps; i++) {
              const norm = i / steps;
              const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, norm);
              const binFloat = (hz / nyquist) * freq.length;
              const b0 = Math.floor(binFloat);
              const b1 = Math.min(b0 + 1, freq.length - 1);
              const frac = binFloat - b0;
              const val = (freq[b0] * (1 - frac) + freq[b1] * frac) / 255;
              const x = norm * w;
              const y = specH - val * (specH - 18 * dpr);
              ctx.lineTo(x, y);
            }
            ctx.lineTo(w, specH);
            ctx.closePath();

            const grad = ctx.createLinearGradient(0, 0, 0, specH);
            grad.addColorStop(0, 'rgba(245, 158, 11, 0.42)');
            grad.addColorStop(1, 'rgba(245, 158, 11, 0.03)');
            ctx.fillStyle = grad;
            ctx.fill();

            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
              const norm = i / steps;
              const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, norm);
              const binFloat = (hz / nyquist) * freq.length;
              const b0 = Math.floor(binFloat);
              const b1 = Math.min(b0 + 1, freq.length - 1);
              const frac = binFloat - b0;
              const val = (freq[b0] * (1 - frac) + freq[b1] * frac) / 255;
              const x = norm * w;
              const y = specH - val * (specH - 18 * dpr);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = '#F59E0B';
            ctx.lineWidth = 2 * dpr;
            ctx.stroke();
          }

          // Divider for waveform oscilloscope
          ctx.strokeStyle = '#222831';
          ctx.lineWidth = 1 * dpr;
          ctx.beginPath();
          ctx.moveTo(0, waveTop - 4 * dpr);
          ctx.lineTo(w, waveTop - 4 * dpr);
          ctx.stroke();

          // Center line of oscilloscope
          const waveMid = waveTop + waveH / 2;
          ctx.strokeStyle = '#19202A';
          ctx.beginPath();
          ctx.moveTo(0, waveMid);
          ctx.lineTo(w, waveMid);
          ctx.stroke();

          // Draw time-domain waveform
          ctx.beginPath();
          const samplesToShow = Math.min(time.length, 512);
          for (let i = 0; i < samplesToShow; i++) {
            const x = (i / (samplesToShow - 1)) * w;
            const v = running ? (time[i] - 128) / 128 : 0;
            const y = waveMid - v * (waveH * 0.82);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = running ? '#38BDF8' : '#2C3542';
          ctx.lineWidth = 1.6 * dpr;
          ctx.stroke();

          if (!running) {
            ctx.fillStyle = '#6D7787';
            ctx.font = `${12 * dpr}px "Plus Jakarta Sans", sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText('Start engine to inspect live exhaust spectrum and pulse waveform', w / 2, specH / 2 + 8 * dpr);
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [engineRef, running]);

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
        <h3 className="text-sm font-semibold text-[#E8ECF2]">
          Live Exhaust Spectrum &amp; Blowdown Waveform
        </h3>
        <div className="flex items-center gap-3 text-xs text-[#7D8796]">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-amber-500 inline-block" />
            Live output
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-sky-400/70 inline-block" />
            Reference peaks (Hz)
          </span>
        </div>
      </div>
      <div className="rounded-lg border border-[#222831] overflow-hidden bg-[#0B0E12]">
        <canvas ref={canvasRef} className="w-full h-56 block" />
      </div>
    </div>
  );
};
