const SOUND_PREF_KEY = 'dhanam_pos_sound_enabled';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isScannerSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage.getItem(SOUND_PREF_KEY);
    return val !== 'false';
  } catch {
    return true;
  }
}

export function setScannerSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

function playTone(
  ctx: AudioContext,
  frequency: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'sine',
  peakGain = 0.16,
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, ctx.currentTime + startOffset);

  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(peakGain, ctx.currentTime + startOffset + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

/**
 * Crisp, pleasant dual-tone retail checkout chime (C6 -> G6) played on successful barcode scan.
 */
export function playBarcodeScanSound(force = false): void {
  if (!force && !isScannerSoundEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (ctx) {
      playTone(ctx, 1046.5, 0, 0.095, 'triangle', 0.18);
      playTone(ctx, 1568.0, 0.068, 0.14, 'sine', 0.16);
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([25]);
    }
  } catch {
    // Audio playback blocked or unavailable
  }
}

/**
 * Soft double low tone for unknown barcode / out-of-stock scan warning.
 */
export function playBarcodeErrorSound(force = false): void {
  if (!force && !isScannerSoundEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (ctx) {
      playTone(ctx, 320, 0, 0.11, 'sawtooth', 0.07);
      playTone(ctx, 240, 0.12, 0.16, 'sawtooth', 0.07);
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([45, 35, 45]);
    }
  } catch {
    // Audio playback blocked or unavailable
  }
}

/**
 * Warm three-note ascending chime played when a bill is completed and saved.
 */
export function playBillCompleteSound(force = false): void {
  if (!force && !isScannerSoundEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (ctx) {
      playTone(ctx, 523.25, 0, 0.14, 'triangle', 0.14);
      playTone(ctx, 659.25, 0.09, 0.15, 'triangle', 0.14);
      playTone(ctx, 783.99, 0.18, 0.28, 'sine', 0.16);
    }
  } catch {
    // Audio playback blocked or unavailable
  }
}
