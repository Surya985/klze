import React, { useRef } from 'react';
import { Play, Square } from 'lucide-react';
import { VIDEO_SPECTRAL_MARKERS } from '../types/engine';

interface ReferenceVideoPanelProps {
  onReplayPattern: () => void;
  onStopPattern: () => void;
  isReplaying: boolean;
}

export const ReferenceVideoPanel: React.FC<ReferenceVideoPanelProps> = ({
  onReplayPattern,
  onStopPattern,
  isReplaying,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const handlePlayWithSync = () => {
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.muted = true; // mute video audio so user hears the live synth matching the exact rev blips
      videoRef.current.play().catch(() => {});
    }
    onReplayPattern();
  };

  const handleStopSync = () => {
    if (videoRef.current) {
      videoRef.current.pause();
    }
    onStopPattern();
  };

  return (
    <section id="reference" className="border-t border-[#1E242D] pt-10 pb-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5">
          <div className="rounded-lg border border-[#222831] bg-[#0B0E12] overflow-hidden max-w-sm mx-auto lg:mx-0">
            <video
              ref={videoRef}
              src="/assets/aistudio/WhatsApp_Video_2026-12-15_at_10.35.06_AM__2__5f10fbfc.mp4"
              controls
              playsInline
              className="w-full h-auto block max-h-[420px] object-cover"
            />
          </div>
        </div>

        <div className="lg:col-span-7 space-y-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-display font-bold tracking-wide text-[#E8ECF2]">
              Reference Video Calibration
            </h2>
            <p className="text-sm text-[#8B95A5] mt-2 leading-relaxed max-w-2xl">
              The default exhaust model is calibrated directly to the uploaded cockpit clip. Play the video with sound to compare directly, or run the synced throttle pattern (with video muted) to hear the synthesized KL-V6 follow the same idle, sharp blips, high rev pull, and choppy decel cadence.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isReplaying ? (
              <button
                type="button"
                onClick={handleStopSync}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-red-600 hover:bg-red-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                Stop Replay
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePlayWithSync}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#090B0E] bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Sync Synth to Video
              </button>
            )}
          </div>

          {/* Measured Peak Table */}
          <div className="border-t border-[#222831] pt-4">
            <div className="text-xs font-medium text-[#9AA5B4] mb-3">
              Key acoustic peaks measured from the reference audio (10.75 s clip)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              {VIDEO_SPECTRAL_MARKERS.map((m) => (
                <div key={m.hz} className="border-t border-[#222831] pt-2">
                  <div className="font-mono text-base font-semibold text-sky-400 tabular-nums">
                    {m.label}
                  </div>
                  <div className="text-xs text-[#7D8796] mt-0.5">{m.note}</div>
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs text-[#7D8796] leading-relaxed">
            Idle holds strong sub-150 Hz cabin bloom (~62 Hz bank order and ~127 Hz resonance). On rev blips, energy jumps sharply at 118 Hz, 227 Hz, and 358 Hz with a characteristic hollow dip between 150 and 210 Hz, while stainless rasp and thin-wall overtones rise roughly +20 dB near peak RPM (1.8–3.2 kHz).
          </p>
        </div>
      </div>
    </section>
  );
};
