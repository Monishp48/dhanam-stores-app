import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight, Sparkles } from 'lucide-react';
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

const PARTICLES = [
  { left: '12%', top: '22%', size: 'h-1.5 w-1.5', delay: '0s' },
  { left: '84%', top: '18%', size: 'h-1 w-1', delay: '0.6s' },
  { left: '22%', top: '76%', size: 'h-1 w-1', delay: '1.1s' },
  { left: '74%', top: '72%', size: 'h-1.5 w-1.5', delay: '0.35s' },
  { left: '48%', top: '14%', size: 'h-1 w-1', delay: '1.4s' },
  { left: '34%', top: '84%', size: 'h-1.5 w-1.5', delay: '0.9s' },
  { left: '64%', top: '30%', size: 'h-1 w-1', delay: '1.8s' },
  { left: '88%', top: '54%', size: 'h-1.5 w-1.5', delay: '0.2s' },
];

export function IntroAnimation({
  storeName = 'DHANAM STORES',
  logoUrl = '',
  enabled = true,
  reducedMotionSetting = false,
  resourcesReady = true,
  onComplete,
}: IntroAnimationProps) {
  const [visible, setVisible] = useState(() => enabled && shouldPlayIntro());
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

    const minMs = reducedMotion ? 800 : 2700;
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
    }, 6200);

    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, [visible, reducedMotion, onComplete]);

  useEffect(() => {
    if (!visible || !minSequenceDone || !resourcesReady || completedRef.current) return;
    const exitDelay = reducedMotion ? 90 : 250;
    const t = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        markIntroPlayed();
        setVisible(false);
        onComplete();
      }
    }, exitDelay);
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

  const title = (storeName || 'DHANAM STORES').toUpperCase();
  const displayLogo = logoUrl || STORE_ASSETS.logoMark;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="dhanam-cinematic-intro"
          initial={{ opacity: 1 }}
          exit={{
            opacity: 0,
            scale: reducedMotion ? 1 : 1.02,
            transition: { duration: reducedMotion ? 0.2 : 0.5, ease: [0.22, 1, 0.36, 1] },
          }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-[#0A0F24] px-5 text-white select-none"
          role="dialog"
          aria-label="Dhanam Stores Welcome Introduction"
        >
          {/* Stage 1: Deep Navy & Royal Purple atmospheric backdrop */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0.45 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reducedMotion ? 0.2 : 1.1 }}
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 42%, rgba(91, 33, 182, 0.36) 0%, rgba(234, 88, 12, 0.14) 34%, rgba(15, 23, 42, 0.96) 68%, #070B19 100%)',
            }}
          />

          {/* Subtle warm coral/amber atmospheric sweep */}
          {!reducedMotion && (
            <div
              aria-hidden="true"
              className="intro-light-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-amber-300/15 to-transparent"
            />
          )}

          {/* Ambient floating particles */}
          {!reducedMotion && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              {PARTICLES.map((dot, idx) => (
                <span
                  key={idx}
                  style={{ left: dot.left, top: dot.top, animationDelay: dot.delay }}
                  className={`intro-particle absolute rounded-full bg-orange-300/60 ${dot.size}`}
                />
              ))}
            </div>
          )}

          {/* Centerpiece Brand Choreography */}
          <div className="relative z-10 flex max-w-2xl flex-col items-center text-center">
            {/* Stage 2: Custom Brand Logo Reveal */}
            <motion.div
              initial={reducedMotion ? { opacity: 0 } : { scale: 0.65, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: reducedMotion ? 0.25 : 0.75, ease: [0.22, 1, 0.36, 1] }}
              className="relative mb-6 flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center overflow-hidden rounded-2xl border border-amber-300/45 bg-[#172554] shadow-2xl shadow-violet-950/80"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/20"
              />
              <img
                src={resolveApiUrl(displayLogo)}
                alt={title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              {!reducedMotion && (
                <div
                  aria-hidden="true"
                  className="intro-logo-sheen pointer-events-none absolute inset-y-0 -left-full w-1/2 bg-gradient-to-r from-transparent via-amber-200/45 to-transparent"
                />
              )}
            </motion.div>

            {/* Stage 3: Brand Name + Smooth Letter-Spacing & Tagline */}
            <motion.h1
              initial={
                reducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 12, letterSpacing: '0.36em' }
              }
              animate={{ opacity: 1, y: 0, letterSpacing: '0.16em' }}
              transition={{
                delay: reducedMotion ? 0.1 : 0.5,
                duration: reducedMotion ? 0.25 : 0.8,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="font-display text-2xl font-extrabold text-white sm:text-5xl pl-[0.16em]"
            >
              {title}
            </motion.h1>

            <motion.div
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{
                delay: reducedMotion ? 0.15 : 0.85,
                duration: reducedMotion ? 0.2 : 0.65,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="my-4 sm:my-5 h-[2px] w-44 origin-center bg-gradient-to-r from-transparent via-orange-400 to-transparent sm:w-64"
            />

            <motion.p
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                delay: reducedMotion ? 0.18 : 1.1,
                duration: reducedMotion ? 0.2 : 0.6,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="text-xs font-medium tracking-[0.14em] text-amber-200/95 sm:text-base"
            >
              Everything You Need, All in One Place.
            </motion.p>

            {/* Stage 4: Genuine Non-Percentage Loading Indicator */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: reducedMotion ? 0.2 : 1.35, duration: 0.45 }}
              className="mt-8 flex flex-col items-center gap-2.5"
            >
              <div className="relative h-1 w-44 sm:w-52 overflow-hidden rounded-full bg-white/10">
                {reducedMotion ? (
                  <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-violet-400 via-orange-400 to-amber-300 opacity-85" />
                ) : (
                  <div className="intro-loader-bar h-full w-1/2 rounded-full bg-gradient-to-r from-violet-400 via-orange-400 to-amber-300" />
                )}
              </div>
              <p className="text-[11px] font-medium tracking-wider text-slate-300">
                {resourcesReady ? 'Opening store experience' : 'Loading store workspace'}
              </p>
            </motion.div>
          </div>

          {/* Accessibility & Skip Controls */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: reducedMotion ? 0.15 : 0.5, duration: 0.35 }}
            className="no-print absolute bottom-5 right-5 left-5 sm:left-auto flex items-center justify-between sm:justify-end gap-2.5 z-10"
          >
            <button
              type="button"
              onClick={handleToggleReducedMotion}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[11px] font-medium text-slate-200 transition hover:bg-white/15"
              title="Toggle reduced motion accessibility mode"
            >
              <Sparkles className="h-3.5 w-3.5 text-orange-300" />
              <span>{reducedMotion ? 'Motion: Reduced' : 'Reduce Motion'}</span>
            </button>
            <button
              type="button"
              onClick={handleSkip}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              Skip Intro
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
