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
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-white px-6 text-[#252525] select-none transition-opacity duration-200 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      role="dialog"
      aria-label="Dhanam Stores Welcome Introduction"
    >
      {/* Clean Ruby-White subtle radial */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(185, 28, 28, 0.08) 0%, rgba(247, 247, 248, 0.6) 52%, #FFFFFF 85%)',
        }}
      />

      {/* Centered Brand Reveal */}
      <div className="relative z-10 flex max-w-lg flex-col items-center text-center">
        <div className="relative mb-6 flex items-center justify-center">
          <div
            className={`flex h-20 w-20 sm:h-24 sm:w-24 items-center justify-center overflow-hidden rounded-3xl border border-[#991B1B]/20 bg-[#B91C1C] shadow-lg ${
              reducedMotion ? '' : 'ds-logo-reveal'
            }`}
          >
            {logoUrl && !displayLogo.includes('dhanam_logo_mark') ? (
              <img
                src={resolveApiUrl(displayLogo)}
                alt={title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <svg viewBox="0 0 48 48" className="h-14 w-14 sm:h-16 sm:w-16" fill="none" aria-hidden="true">
                <path
                  d="M12.5 15.5H19C23.5 15.5 26.2 18.6 26.2 24C26.2 29.4 23.5 32.5 19 32.5H12.5V15.5Z"
                  stroke="#FFFFFF"
                  strokeWidth="3.2"
                  strokeLinejoin="round"
                />
                <path
                  d="M35.4 18.7C34.6 16.9 32.9 15.8 30.6 15.8C27.9 15.8 26.2 17.3 26.2 19.6C26.2 21.8 27.9 22.9 30.9 23.9C33.8 24.8 35.6 26.1 35.6 28.6C35.6 31.1 33.4 32.7 30.3 32.7C27.8 32.7 25.9 31.7 25 29.9"
                  stroke="#FEE2E2"
                  strokeWidth="2.9"
                  strokeLinecap="round"
                />
                <circle cx="17.8" cy="24" r="2" fill="#FFFFFF" />
              </svg>
            )}
          </div>
          <div
            className={`-ml-3 mt-12 flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E4E7] bg-white text-[#B91C1C] shadow-sm ${
              reducedMotion ? '' : 'ds-ribbon-glide'
            }`}
            aria-hidden="true"
          >
            <ShoppingBag className="h-4 w-4" />
          </div>
        </div>

        <h1
          className={`font-display text-2xl sm:text-4xl font-extrabold tracking-[0.12em] text-[#252525] pl-[0.12em] ${
            reducedMotion ? '' : 'ds-slide-up'
          }`}
        >
          {title}
        </h1>

        <div className="my-3.5 h-[2px] w-20 rounded-full bg-[#B91C1C]" />

        <p
          className={`text-xs sm:text-sm font-semibold tracking-[0.16em] uppercase text-[#71717A] ${
            reducedMotion ? '' : 'ds-slide-up-delay-1'
          }`}
        >
          Enterprise Retail &amp; POS
        </p>

        {/* Clean Progress Track */}
        <div className="mt-7 flex flex-col items-center gap-2">
          <div className="relative h-1.5 w-44 overflow-hidden rounded-full bg-[#F4F4F5]">
            <div
              className={`h-full w-full rounded-full bg-[#B91C1C] ${
                reducedMotion ? 'w-2/3' : 'ds-progress-fill'
              }`}
            />
          </div>
          <p className="text-[11px] font-medium text-[#71717A]">
            {resourcesReady ? 'Ready to serve' : 'Opening store workspace'}
          </p>
        </div>
      </div>

      {/* Accessibility & Skip Controls */}
      <div className="no-print absolute bottom-5 right-5 left-5 sm:left-auto flex items-center justify-between sm:justify-end gap-2 z-10">
        <button
          type="button"
          onClick={handleToggleReducedMotion}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E4E7] bg-white px-3.5 py-1.5 text-[11px] font-medium text-[#71717A] transition-colors hover:border-[#B91C1C]/40 hover:text-[#B91C1C]"
          title="Toggle reduced motion accessibility mode"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#B91C1C]" />
          <span>{reducedMotion ? 'Motion: Reduced' : 'Reduce Motion'}</span>
        </button>
        <button
          type="button"
          onClick={handleSkip}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#B91C1C] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#991B1B]"
        >
          Skip Intro
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
