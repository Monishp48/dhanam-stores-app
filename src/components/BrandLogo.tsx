import { useState } from 'react';
import { resolveApiUrl } from '../lib/api';
import { STORE_ASSETS } from '../lib/assets';

interface BrandLogoProps {
  logoUrl?: string;
  storeName?: string;
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  darkText?: boolean;
}

export function BrandLogo({
  logoUrl,
  storeName = 'DHANAM STORES',
  size = 'md',
  showWordmark = true,
  darkText = true,
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedSrc = logoUrl && !imgFailed ? resolveApiUrl(logoUrl) : STORE_ASSETS.logoMark;

  const boxClass =
    size === 'lg'
      ? 'w-12 h-12 rounded-xl'
      : size === 'sm'
      ? 'w-8 h-8 rounded-lg'
      : 'w-10 h-10 rounded-xl';

  return (
    <div className="inline-flex items-center gap-2.5 shrink-0">
      <div
        className={`${boxClass} overflow-hidden border border-[#D5A642]/50 bg-[#174D35] shadow-sm flex items-center justify-center shrink-0`}
      >
        {!imgFailed ? (
          <img
            src={resolvedSrc}
            alt={storeName}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <svg
            viewBox="0 0 36 36"
            className="w-6 h-6"
            fill="none"
            aria-hidden="true"
          >
            <rect x="2" y="2" width="32" height="32" rx="8" fill="#174D35" />
            <path
              d="M11 10h7.5c4.4 0 7.5 3.1 7.5 8s-3.1 8-7.5 8H11V10z"
              stroke="#D5A642"
              strokeWidth="2.5"
            />
            <path d="M14.5 14v8h3.8c2.2 0 3.7-1.6 3.7-4s-1.5-4-3.7-4h-3.8z" fill="#FAF8F0" />
          </svg>
        )}
      </div>
      {showWordmark && (
        <span
          className={`font-editorial font-semibold tracking-tight whitespace-nowrap ${
            size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-sm' : 'text-base'
          } ${darkText ? 'text-[#252B27] dark:text-white' : 'text-white'}`}
        >
          {storeName}
        </span>
      )}
    </div>
  );
}
