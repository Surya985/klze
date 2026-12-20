export type EngineVariant = 'KL-ZE' | 'KL-DE';

export type PipeMaterial = 'mild_steel' | 'stainless' | 'titanium';

export type VrisMode = 'auto' | 'closed' | 'stage1' | 'stage2';

export interface EngineParams {
  variant: EngineVariant;
  compressionRatio: number;      // 8.8 - 11.0 (KL-DE: 9.2, KL-ZE: 10.0)
  combustionWobble: number;      // 0 - 1 (cycle-to-cycle organic variation)
  idleRpm: number;               // 700 - 1150
  downpipeOffsetMs: number;      // 0 - 8 ms (front bank arrival delay vs rear bank)
  mergeSharpness: number;        // 0 - 1 (0 = wide stubby collector, 1 = shallow sharp Y-merge)
  primaryLength: number;         // 0.75 - 1.35 scale (longer = lower resonant weight)
  pipeDiameterMm: number;        // 45 - 76 mm (mid-size tight vs oversized hollow)
  pipeMaterial: PipeMaterial;
  turbulenceRasp: number;        // 0 - 1 (crush bends, slip joints, weld beads)
  boundaryReflection: number;    // 0 - 1 (underbody/asphalt/rear bumper low reinforcement)
  vrisMode: VrisMode;
  masterVolume: number;          // 0 - 1
  springReturn: boolean;         // gas pedal spring return behavior
  cabinMicMode: boolean;         // warm interior mic coloring matching reference video
}

export interface VrisState {
  shutter1Open: boolean;
  shutter2Open: boolean;
  stageLabel: string;
  stageCode: 'closed' | 'stage1' | 'stage2' | 'top_closed';
  resonantHz: number;
}

export interface EngineTelemetry {
  running: boolean;
  rpm: number;
  throttle: number;              // 0..1
  tipInBoost: number;            // 0..1 transient pressure spike on abrupt open
  crankDeg: number;              // 0..720
  activeCylinder: number;        // 1..6
  manifoldVacuumInHg: number;    // 0..24 inHg (idle high vacuum, WOT near 0)
  cylinderPressureBar: number;   // peak combustion pressure proxy
  firingFreqHz: number;          // RPM / 20 for 4-stroke V6
  halfOrderHz: number;           // RPM / 40 (bank-pair bunching frequency)
  limiterActive: boolean;
  vris: VrisState;
}

export interface VariantSpec {
  id: EngineVariant;
  name: string;
  displacementCc: number;
  boreMm: number;
  strokeMm: number;
  defaultCr: number;
  redlineRpm: number;
  fuelCutRpm: number;
  vrisOpen1: number;
  vrisOpen2: number;
  vrisCloseTop: number;
  peakHpRpm: number;
  description: string;
}

export const VARIANT_SPECS: Record<EngineVariant, VariantSpec> = {
  'KL-ZE': {
    id: 'KL-ZE',
    name: 'Mazda KL-ZE (JDM)',
    displacementCc: 2497,
    boreMm: 84.5,
    strokeMm: 74.2,
    defaultCr: 10.0,
    redlineRpm: 9800,
    fuelCutRpm: 9800,
    vrisOpen1: 3600,
    vrisOpen2: 4600,
    vrisCloseTop: 6600,
    peakHpRpm: 6500,
    description: 'High-compression JDM spec with sharper blowdown crack and higher VRIS switch points.',
  },
  'KL-DE': {
    id: 'KL-DE',
    name: 'Mazda KL-DE (USDM/EUDM)',
    displacementCc: 2497,
    boreMm: 84.5,
    strokeMm: 74.2,
    defaultCr: 9.2,
    redlineRpm: 9800,
    fuelCutRpm: 9800,
    vrisOpen1: 3250,
    vrisOpen2: 4250,
    vrisCloseTop: 6250,
    peakHpRpm: 5500,
    description: 'Standard 9.2:1 compression spec with earlier VRIS midrange switching and rounder pulse edge.',
  },
};

export const DEFAULT_PARAMS: EngineParams = {
  variant: 'KL-ZE',
  compressionRatio: 10.0,
  combustionWobble: 1.0,
  idleRpm: 1400,
  downpipeOffsetMs: 0.0,
  mergeSharpness: 0.0,
  primaryLength: 1.11,
  pipeDiameterMm: 76,
  pipeMaterial: 'mild_steel',
  turbulenceRasp: 0.50,
  boundaryReflection: 1.0,
  vrisMode: 'auto',
  masterVolume: 0.78,
  springReturn: true,
  cabinMicMode: false,
};

// Measured from the uploaded reference video audio (WhatsApp_Video_2026-12-15_at_10.35.06_AM__2__5f10fbfc.mp4)
export const VIDEO_SPECTRAL_MARKERS = [
  { hz: 62, label: '62 Hz', note: 'Bank/sub rumble' },
  { hz: 118, label: '118 Hz', note: 'Primary bark peak' },
  { hz: 227, label: '227 Hz', note: '2nd harmonic / pipe' },
  { hz: 358, label: '358 Hz', note: 'Quarter-wave ring' },
  { hz: 528, label: '528 Hz', note: 'Mid bark overtone' },
];

// Firing order 1-2-3-4-5-6 alternating Rear (1-3-5) and Front (2-4-6)
export const FIRING_SEQUENCE = [
  { cylinder: 1, bank: 'rear' as const, crankDeg: 0 },
  { cylinder: 2, bank: 'front' as const, crankDeg: 120 },
  { cylinder: 3, bank: 'rear' as const, crankDeg: 240 },
  { cylinder: 4, bank: 'front' as const, crankDeg: 360 },
  { cylinder: 5, bank: 'rear' as const, crankDeg: 480 },
  { cylinder: 6, bank: 'front' as const, crankDeg: 600 },
];

// Keyframe throttle replay extracted from the 10.75s reference video audio RMS/peak envelope
export const VIDEO_THROTTLE_KEYFRAMES: Array<{ t: number; throttle: number }> = [
  { t: 0.0, throttle: 0.0 },
  { t: 0.55, throttle: 0.0 },
  { t: 0.72, throttle: 0.52 },
  { t: 0.92, throttle: 0.64 },
  { t: 1.08, throttle: 0.0 },
  { t: 1.32, throttle: 0.34 },
  { t: 1.52, throttle: 0.0 },
  { t: 1.78, throttle: 0.48 },
  { t: 1.98, throttle: 0.62 },
  { t: 2.18, throttle: 0.0 },
  { t: 2.48, throttle: 0.58 },
  { t: 2.66, throttle: 0.0 },
  { t: 2.86, throttle: 0.68 },
  { t: 3.08, throttle: 0.56 },
  { t: 3.25, throttle: 0.0 },
  { t: 3.38, throttle: 0.55 },
  { t: 3.55, throttle: 0.0 },
  { t: 4.02, throttle: 0.56 },
  { t: 4.28, throttle: 0.62 },
  { t: 4.55, throttle: 0.38 },
  { t: 4.74, throttle: 0.88 },
  { t: 4.96, throttle: 0.0 },
  { t: 5.15, throttle: 0.48 },
  { t: 5.38, throttle: 0.36 },
  { t: 5.65, throttle: 0.62 },
  { t: 5.88, throttle: 0.76 },
  { t: 6.18, throttle: 0.45 },
  { t: 6.32, throttle: 0.0 },
  { t: 6.52, throttle: 0.48 },
  { t: 6.72, throttle: 0.0 },
  { t: 7.18, throttle: 0.54 },
  { t: 7.42, throttle: 0.62 },
  { t: 7.62, throttle: 0.0 },
  { t: 7.75, throttle: 0.58 },
  { t: 7.95, throttle: 0.0 },
  { t: 8.32, throttle: 0.58 },
  { t: 8.52, throttle: 0.0 },
  { t: 8.75, throttle: 0.62 },
  { t: 8.95, throttle: 0.0 },
  { t: 9.32, throttle: 0.56 },
  { t: 9.58, throttle: 0.72 },
  { t: 9.85, throttle: 0.35 },
  { t: 10.12, throttle: 0.0 },
  { t: 10.35, throttle: 0.64 },
  { t: 10.55, throttle: 0.0 },
  { t: 10.75, throttle: 0.0 },
];

export function computeVrisState(
  rpm: number,
  params: EngineParams
): VrisState {
  const spec = VARIANT_SPECS[params.variant];
  let shutter1Open = false;
  let shutter2Open = false;
  let stageCode: VrisState['stageCode'] = 'closed';
  let stageLabel = 'Long Path · Both Closed';
  let resonantHz = 195;

  if (params.vrisMode === 'closed') {
    shutter1Open = false;
    shutter2Open = false;
    stageCode = 'closed';
    stageLabel = 'Manual · Both Closed';
    resonantHz = 195;
  } else if (params.vrisMode === 'stage1') {
    shutter1Open = true;
    shutter2Open = false;
    stageCode = 'stage1';
    stageLabel = 'Manual · Shutter #1 Open';
    resonantHz = 335;
  } else if (params.vrisMode === 'stage2') {
    shutter1Open = true;
    shutter2Open = true;
    stageCode = 'stage2';
    stageLabel = 'Manual · Both Open';
    resonantHz = 510;
  } else {
    if (rpm >= spec.vrisCloseTop) {
      shutter1Open = false;
      shutter2Open = false;
      stageCode = 'top_closed';
      stageLabel = `Top-End Closed (≥${spec.vrisCloseTop})`;
      resonantHz = 660;
    } else if (rpm >= spec.vrisOpen2) {
      shutter1Open = true;
      shutter2Open = true;
      stageCode = 'stage2';
      stageLabel = `Stage 2 · #1 & #2 Open`;
      resonantHz = 510;
    } else if (rpm >= spec.vrisOpen1) {
      shutter1Open = true;
      shutter2Open = false;
      stageCode = 'stage1';
      stageLabel = `Stage 1 · #1 Open`;
      resonantHz = 335;
    } else {
      shutter1Open = false;
      shutter2Open = false;
      stageCode = 'closed';
      stageLabel = `Long Path · <${spec.vrisOpen1} RPM`;
      resonantHz = 195;
    }
  }

  return { shutter1Open, shutter2Open, stageLabel, stageCode, resonantHz };
}
