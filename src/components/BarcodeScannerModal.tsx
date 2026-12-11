import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  RefreshCw,
  ScanBarcode,
  SwitchCamera,
  X,
  AlertTriangle,
} from 'lucide-react';
import { BarcodeFormat as ZxingFormat, DecodeHintType } from '@zxing/library';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { normalizeScannedBarcode } from '../lib/barcodeLookup';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  title?: string;
  subtitle?: string;
  continuous?: boolean;
}

const SUPPORTED_ZXING_FORMATS = [
  ZxingFormat.EAN_13,
  ZxingFormat.EAN_8,
  ZxingFormat.UPC_A,
  ZxingFormat.UPC_E,
  ZxingFormat.CODE_128,
  ZxingFormat.CODE_39,
  ZxingFormat.ITF,
  ZxingFormat.QR_CODE,
];

function playBeep(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1040;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      try {
        osc.stop();
        ctx.close().catch(() => {});
      } catch {
        // ignore
      }
    }, 90);
  } catch {
    // Ignore audio context restriction
  }
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      navigator.vibrate(60);
    } catch {
      // Ignore vibration errors
    }
  }
}

async function waitForVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('loadedmetadata', done);
      video.removeEventListener('canplay', done);
      resolve();
    };
    video.addEventListener('loadedmetadata', done);
    video.addEventListener('canplay', done);
    setTimeout(done, 1800);
  });
}

export function BarcodeScannerModal({
  open,
  onClose,
  onDetected,
  title = 'Mobile Camera Barcode Scanner',
  subtitle = 'Supports EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39 & QR Code',
  continuous = false,
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const detectorTimerRef = useRef<number | null>(null);
  const sessionTokenRef = useRef<number>(0);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [engineLabel, setEngineLabel] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [lastDetected, setLastDetected] = useState('');
  const [manualCode, setManualCode] = useState('');

  const stopCamera = () => {
    sessionTokenRef.current += 1;
    if (detectorTimerRef.current !== null) {
      window.clearInterval(detectorTimerRef.current);
      detectorTimerRef.current = null;
    }
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // ignore
      }
      controlsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
    setTorchOn(false);
    setTorchSupported(false);
  };

  const handleCodeMatch = (raw: string) => {
    const clean = normalizeScannedBarcode(raw);
    if (!clean) return;
    const now = Date.now();
    // Anti-duplicate debounce within 1.5s
    if (lastScanRef.current.code === clean && now - lastScanRef.current.at < 1500) {
      return;
    }
    lastScanRef.current = { code: clean, at: now };
    setLastDetected(clean);
    playBeep();
    onDetected(clean);
    if (!continuous) {
      stopCamera();
      onClose();
    }
  };

  const acquireCameraStream = async (preferredDeviceId?: string): Promise<MediaStream> => {
    if (preferredDeviceId) {
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          deviceId: { exact: preferredDeviceId },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
    }

    // Prefer rear environment camera on Android / iOS, fallback smoothly for laptops
    const candidateConstraints: MediaStreamConstraints[] = [
      {
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      },
      {
        audio: false,
        video: { facingMode: 'environment' },
      },
      {
        audio: false,
        video: true,
      },
    ];

    let lastErr: any;
    for (const c of candidateConstraints) {
      try {
        return await navigator.mediaDevices.getUserMedia(c);
      } catch (err: any) {
        lastErr = err;
        const n = String(err?.name || '');
        if (n === 'NotAllowedError' || n === 'PermissionDeniedError') {
          throw err;
        }
      }
    }
    throw lastErr;
  };

  const startZxingDecoder = async (stream: MediaStream, sessionToken: number) => {
    if (!videoRef.current || sessionToken !== sessionTokenRef.current) return;
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_ZXING_FORMATS);
    hints.set(DecodeHintType.TRY_HARDER, true);
    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 160 });
    const controls = await reader.decodeFromStream(stream, videoRef.current, (result) => {
      if (sessionToken !== sessionTokenRef.current) return;
      if (result) {
        handleCodeMatch(result.getText());
      }
    });
    if (sessionToken !== sessionTokenRef.current) {
      controls.stop();
      return;
    }
    controlsRef.current = controls;
    setEngineLabel('ZXing Multi-Format');
  };

  const startCamera = async (preferredDeviceId?: string) => {
    stopCamera();
    const mySession = sessionTokenRef.current;
    setCameraState('starting');
    setErrorMsg('');
    setEngineLabel('');

    if (typeof window !== 'undefined' && !window.isSecureContext && window.location.hostname !== 'localhost') {
      setCameraState('error');
      setErrorMsg('Camera access requires HTTPS or localhost. Open the app over a secure HTTPS URL to use mobile camera scanning.');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('error');
      setErrorMsg(
        'Camera API is unavailable in this browser. Grant camera access over HTTPS or use a USB barcode scanner / manual code entry.'
      );
      return;
    }

    try {
      const stream = await acquireCameraStream(preferredDeviceId);
      // Cancel cleanly if user closed modal while waiting for permission prompt
      if (mySession !== sessionTokenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.setAttribute('playsinline', 'true');
        videoRef.current.setAttribute('muted', 'true');
        videoRef.current.muted = true;
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
        await waitForVideoReady(videoRef.current);
      }

      if (mySession !== sessionTokenRef.current) {
        stopCamera();
        return;
      }

      // Inspect torch & camera switching capabilities
      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities ? (track.getCapabilities() as any) : null;
      setTorchSupported(Boolean(caps?.torch));

      const allDevs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (mySession !== sessionTokenRef.current) return;
      const videoDevs = allDevs.filter((d) => d.kind === 'videoinput');
      setDevices(videoDevs);
      if (!preferredDeviceId && track?.getSettings?.().deviceId) {
        setSelectedDeviceId(track.getSettings().deviceId || '');
      }

      setCameraState('active');

      // Use Native BarcodeDetector ONLY when browser confirms 1D product barcode support (ean_13 + code_128)
      const NativeDetector = (window as any).BarcodeDetector;
      let useNative = false;
      if (NativeDetector && typeof NativeDetector.getSupportedFormats === 'function') {
        try {
          const supported = (await NativeDetector.getSupportedFormats()) as string[];
          if (supported.includes('ean_13') && supported.includes('code_128')) {
            useNative = true;
          }
        } catch {
          useNative = false;
        }
      }

      if (mySession !== sessionTokenRef.current) return;

      if (useNative && NativeDetector) {
        try {
          const detector = new NativeDetector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'],
          });
          setEngineLabel('Hardware BarcodeDetector');
          detectorTimerRef.current = window.setInterval(async () => {
            if (mySession !== sessionTokenRef.current || !videoRef.current) return;
            if (videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0) return;
            try {
              const hits = await detector.detect(videoRef.current);
              if (hits && hits.length > 0 && hits[0].rawValue) {
                handleCodeMatch(hits[0].rawValue);
              }
            } catch {
              // ignore transient frame error
            }
          }, 160);
          return;
        } catch {
          // Fall back cleanly to ZXing below
        }
      }

      await startZxingDecoder(stream, mySession);
    } catch (err: any) {
      if (mySession !== sessionTokenRef.current) return;
      stopCamera();
      setCameraState('error');
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg('Camera permission was denied. Allow camera access in browser site settings, then click Retry Camera.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg('No camera device was detected. Connect a webcam/mobile camera or use a USB barcode scanner / manual code below.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setErrorMsg('Camera is currently in use by another app or tab. Close the other camera app and click Retry Camera.');
      } else {
        setErrorMsg(err?.message || 'Unable to start camera stream.');
      }
    }
  };

  useEffect(() => {
    if (open) {
      setLastDetected('');
      setManualCode('');
      startCamera(selectedDeviceId || undefined);
    } else {
      stopCamera();
    }
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      // ignore if driver rejects torch constraint
    }
  };

  const cycleCamera = () => {
    if (devices.length < 2) return;
    const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const nextDev = devices[(idx + 1) % devices.length];
    if (nextDev) {
      setSelectedDeviceId(nextDev.deviceId);
      startCamera(nextDev.deviceId);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#5B21B6] text-white shrink-0">
              <Camera className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-slate-900 truncate">{title}</h2>
              <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close barcode scanner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Live Camera Viewport */}
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-slate-900 border border-slate-800">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover"
            />

            {/* Aiming Reticle Overlay */}
            {cameraState === 'active' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-36 w-64 max-w-[82%] rounded-lg border-2 border-violet-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.38)] flex items-center justify-center">
                  <div className="h-0.5 w-full bg-violet-400/80" />
                </div>
              </div>
            )}

            {cameraState === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 text-white text-xs gap-2 p-4 text-center">
                <RefreshCw className="h-5 w-5 animate-spin text-violet-400" />
                <span>Starting rear camera &amp; barcode decoder...</span>
              </div>
            )}

            {cameraState === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-white text-xs gap-3 p-5 text-center">
                <AlertTriangle className="h-7 w-7 text-amber-400" />
                <p className="leading-relaxed text-slate-200 max-w-sm">{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => startCamera(selectedDeviceId || undefined)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-medium"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry Camera
                </button>
              </div>
            )}

            {/* Floating Camera Controls */}
            {cameraState === 'active' && (
              <div className="absolute bottom-2.5 inset-x-2.5 flex items-center justify-between gap-2">
                <span className="rounded-md bg-slate-950/75 px-2.5 py-1 text-[11px] font-medium text-violet-200">
                  Align barcode inside box{engineLabel ? ` · ${engineLabel}` : ''}
                </span>
                <div className="flex items-center gap-1.5">
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={toggleTorch}
                      className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-[11px] font-medium ${
                        torchOn ? 'bg-amber-400 text-slate-950' : 'bg-slate-950/75 text-white hover:bg-slate-800'
                      }`}
                    >
                      <Flashlight className="h-3.5 w-3.5" />
                      Torch
                    </button>
                  )}
                  {devices.length > 1 && (
                    <button
                      type="button"
                      onClick={cycleCamera}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md bg-slate-950/75 text-white hover:bg-slate-800 text-[11px] font-medium"
                    >
                      <SwitchCamera className="h-3.5 w-3.5" />
                      Switch
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {lastDetected && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <span className="truncate">
                  Scanned: <strong className="font-mono">{lastDetected}</strong>
                </span>
              </div>
              {continuous && (
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onClose();
                  }}
                  className="text-[11px] font-semibold text-emerald-800 underline shrink-0"
                >
                  Done
                </button>
              )}
            </div>
          )}

          {/* Manual Fallback / USB Paste Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                handleCodeMatch(manualCode);
                if (continuous) setManualCode('');
              }
            }}
            className="flex items-center gap-2 pt-1"
          >
            <div className="relative flex-1">
              <ScanBarcode className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Or enter / scan barcode manually..."
                className="h-9 w-full rounded-lg border border-slate-300 pl-8 pr-3 text-xs font-mono"
              />
            </div>
            <button
              type="submit"
              className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap"
            >
              Use Code
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
