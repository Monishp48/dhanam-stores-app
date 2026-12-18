import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ShoppingBag, Sparkles } from 'lucide-react';
import { resolveApiUrl } from '../lib/api';
import { STORE_ASSETS } from '../lib/assets';

interface IntroAnimationProps {
  storeName?: string;
  logoUrl?: string;
  enabled?: boolean;
  reducedMotionSetting?: boolean;
  resourcesReady?: boolean;
  onComplete: () => void;
}

const SESSION_KEY = 'dhanam_intro_played';
const REDUCED_PREF_KEY = 'dhanam_intro_reduced_motion';

export function shouldPlayIntro(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return sessionStorage.getItem(SESSION_KEY) !== '1';
  } catch {
    return false;
  }
}

export function markIntroPlayed(): void {
  try {
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    // Ignore storage restriction errors
  }
}

function detectReducedMotion(settingOverride?: boolean): boolean {
  if (settingOverride) return true;
  try {
    if (typeof window !== 'undefined') {
      if (localStorage.getItem(REDUCED_PREF_KEY) === '1') return true;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

export function IntroAnimation({
  storeName = 'DHANAM STORES',
  logoUrl = '',
  enabled = true,
  reducedMotionSetting = false,
  resourcesReady = true,
  onComplete,
}: IntroAnimationProps) {
  const [visible, setVisible] = useState(() => enabled && shouldPlayIntro());
  const [exiting, setExiting] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => detectReducedMotion(reducedMotionSetting));
  const [minSequenceDone, setMinSequenceDone] = useState(false);
  const completedRef = useRef(false);

  useEffect(() => {
    if (reducedMotionSetting) setReducedMotion(true);
  }, [reducedMotionSetting]);

  useEffect(() => {
    if (!enabled && !completedRef.current) {
      completedRef.current = true;
      markIntroPlayed();
      setVisible(false);
      onComplete();
    }
  }, [enabled, onComplete]);

  useEffect(() => {
    if (!visible) {
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete();
      }
      return;
    }

    // 700–950ms refined brand reveal sequence
    const minMs = reducedMotion ? 220 : 720;
    const minTimer = window.setTimeout(() => {
      setMinSequenceDone(true);
    }, minMs);

    const maxTimer = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        markIntroPlayed();
        setVisible(false);
        onComplete();
      }
    }, 1800);

    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, [visible, reducedMotion, onComplete]);

  useEffect(() => {
    if (!visible || !minSequenceDone || !resourcesReady || completedRef.current) return;
    setExiting(true);
    const fadeMs = reducedMotion ? 60 : 200;
    const t = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        markIntroPlayed();
        setVisible(false);
        onComplete();
      }
    }, fadeMs);
    return () => window.clearTimeout(t);
  }, [visible, minSequenceDone, resourcesReady, reducedMotion, onComplete]);

  const handleSkip = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    markIntroPlayed();
    setVisible(false);
    onComplete();
  };

  const handleToggleReducedMotion = () => {
    const next = !reducedMotion;
    setReducedMotion(next);
    try {
      localStorage.setItem(REDUCED_PREF_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  };

  if (!visible) return null;

  const title = (storeName || 'DHANAM STORES').toUpperCase();
  const displayLogo = logoUrl || STORE_ASSETS.logoMark;

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-[#FAF8F0] px-6 text-[#252B27] select-none transition-opacity duration-200 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      role="dialog"
      aria-label="Dhanam Stores Welcome Introduction"
    >
      {/* Subtle warm editorial wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 38%, rgba(213, 166, 66, 0.14) 0%, rgba(23, 77, 53, 0.05) 48%, #FAF8F0 85%)',
        }}
      />

      {/* Centered Brand Reveal */}
      <div className="relative z-10 flex max-w-lg flex-col items-center text-center">
        <div className="relative mb-5 flex items-center justify-center">
          <div
            className={`flex h-20 w-20 sm:h-24 sm:w-24 items-center justify-center overflow-hidden rounded-2xl border border-[#D5A642]/55 bg-[#174D35] shadow-md ${
              reducedMotion ? '' : 'ds-logo-reveal'
            }`}
          >
            <img
              src={resolveApiUrl(displayLogo)}
              alt={title}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <div
            className={`-ml-3 mt-12 flex h-9 w-9 items-center justify-center rounded-xl border border-[#E6E2D3] bg-white text-[#174D35] shadow-sm ${
              reducedMotion ? '' : 'ds-ribbon-glide'
            }`}
            aria-hidden="true"
          >
            <ShoppingBag className="h-4 w-4 text-[#D5A642]" />
          </div>
        </div>

        <h1
          className={`font-editorial text-2xl sm:text-4xl font-semibold tracking-[0.14em] text-[#174D35] pl-[0.14em] ${
            reducedMotion ? '' : 'ds-slide-up'
          }`}
        >
          {title}
        </h1>

        <div className="my-3.5 h-[1px] w-32 bg-gradient-to-r from-transparent via-[#D5A642] to-transparent" />

        <p
          className={`text-xs sm:text-sm font-medium tracking-[0.18em] uppercase text-[#5A635C] ${
            reducedMotion ? '' : 'ds-slide-up-delay-1'
          }`}
        >
          Your Neighbourhood Store
        </p>

        {/* Clean Progress Track */}
        <div className="mt-7 flex flex-col items-center gap-2">
          <div className="relative h-1 w-44 overflow-hidden rounded-full bg-[#E6E2D3]">
            <div
              className={`h-full w-full rounded-full bg-gradient-to-r from-[#174D35] via-[#39865A] to-[#D5A642] ${
                reducedMotion ? 'w-2/3' : 'ds-progress-fill'
              }`}
            />
          </div>
          <p className="text-[11px] font-medium text-[#5A635C]">
            {resourcesReady ? 'Welcome in' : 'Preparing aisles'}
          </p>
        </div>
      </div>

      {/* Accessibility & Skip Controls */}
      <div className="no-print absolute bottom-5 right-5 left-5 sm:left-auto flex items-center justify-between sm:justify-end gap-2 z-10">
        <button
          type="button"
          onClick={handleToggleReducedMotion}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E2D3] bg-white px-3 py-1.5 text-[11px] font-medium text-[#5A635C] transition-colors hover:border-[#174D35]/40 hover:text-[#174D35]"
          title="Toggle reduced motion accessibility mode"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#D5A642]" />
          <span>{reducedMotion ? 'Motion: Reduced' : 'Reduce Motion'}</span>
        </button>
        <button
          type="button"
          onClick={handleSkip}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#174D35] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#113B29]"
        >
          Skip Intro
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
