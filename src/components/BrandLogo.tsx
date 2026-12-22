import { useState } from 'react';
import { resolveApiUrl } from '../lib/api';

interface BrandLogoProps {
  logoUrl?: string;
  storeName?: string;
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  darkText?: boolean;
  subtitle?: string;
}

/**
 * Modern enterprise "DS" monogram mark in Ruby Red (#B91C1C) and crisp White.
 * Uses an uploaded custom logo image only if explicitly configured in Store Settings.
 */
export function BrandLogo({
  logoUrl,
  storeName = 'DHANAM STORES',
  size = 'md',
  showWordmark = true,
  darkText = true,
  subtitle,
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const customLogo = (logoUrl || '').trim();
  const useCustomImage = Boolean(customLogo) && !imgFailed && !customLogo.includes('dhanam_logo_mark');

  const boxClass =
    size === 'lg'
      ? 'w-12 h-12 rounded-2xl'
      : size === 'sm'
      ? 'w-8 h-8 rounded-xl'
      : 'w-10 h-10 rounded-xl';

  const svgClass = size === 'lg' ? 'w-12 h-12' : size === 'sm' ? 'w-8 h-8' : 'w-10 h-10';

  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <div
        className={`${boxClass} overflow-hidden border border-[#991B1B]/25 bg-[#B91C1C] shadow-sm flex items-center justify-center shrink-0`}
      >
        {useCustomImage ? (
          <img
            src={resolveApiUrl(customLogo)}
            alt={storeName}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <svg
            viewBox="0 0 48 48"
            className={svgClass}
            fill="none"
            aria-hidden="true"
          >
            <rect width="48" height="48" rx="12" fill="#B91C1C" />
            <rect
              x="3.5"
              y="3.5"
              width="41"
              height="41"
              rx="9.5"
              stroke="#FFFFFF"
              strokeOpacity="0.22"
              strokeWidth="1.2"
            />
            {/* Crisp white architectural "D" */}
            <path
              d="M12.5 15.5H19C23.5 15.5 26.2 18.6 26.2 24C26.2 29.4 23.5 32.5 19 32.5H12.5V15.5Z"
              stroke="#FFFFFF"
              strokeWidth="3.2"
              strokeLinejoin="round"
            />
            {/* Precision white "S" ribbon */}
            <path
              d="M35.4 18.7C34.6 16.9 32.9 15.8 30.6 15.8C27.9 15.8 26.2 17.3 26.2 19.6C26.2 21.8 27.9 22.9 30.9 23.9C33.8 24.8 35.6 26.1 35.6 28.6C35.6 31.1 33.4 32.7 30.3 32.7C27.8 32.7 25.9 31.7 25 29.9"
              stroke="#FEE2E2"
              strokeWidth="2.9"
              strokeLinecap="round"
            />
            {/* Retail precision dot */}
            <circle cx="17.8" cy="24" r="2" fill="#FFFFFF" />
          </svg>
        )}
      </div>
      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span
            className={`font-display font-bold tracking-tight whitespace-nowrap ${
              size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-sm' : 'text-[17px]'
            } ${darkText ? 'text-[#252525] dark:text-white' : 'text-white'}`}
          >
            {storeName}
          </span>
          {subtitle ? (
            <span
              className={`text-[10px] font-semibold tracking-[0.12em] uppercase mt-1 whitespace-nowrap ${
                darkText ? 'text-[#B91C1C] dark:text-red-300' : 'text-red-100'
              }`}
            >
              {subtitle}
            </span>
          ) : (
            <span
              className={`text-[10px] font-medium tracking-[0.12em] uppercase mt-0.5 whitespace-nowrap ${
                darkText ? 'text-[#71717A] dark:text-zinc-400' : 'text-white/80'
              }`}
            >
              Supermarket &amp; POS
            </span>
          )}
        </div>
      )}
    </div>
  );
}
