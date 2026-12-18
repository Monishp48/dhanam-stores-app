import type { StoreSettings } from '../types';

export const BRAND_PALETTE = {
  primary: '#174D35',
  primaryHover: '#113B29',
  secondary: '#39865A',
  secondaryHover: '#2E6E4A',
  background: '#FAF8F0',
  surface: '#FFFFFF',
  surfaceMuted: '#F3EFE0',
  accent: '#D5A642',
  accentSoft: '#F5EDD6',
  text: '#252B27',
  textMuted: '#5A635C',
  border: '#E6E2D3',
} as const;

const LEGACY_PRIMARY_DEFAULTS = new Set(['#5b21b6', '#4c1d95', '#7c3aed', '#6d28d9']);
const LEGACY_SECONDARY_DEFAULTS = new Set(['#ea580c', '#c2410c', '#f97316']);

export function resolveBrandColors(appearance?: Partial<StoreSettings['appearance']> | null) {
  const rawPrimary = (appearance?.primary_color || '').trim();
  const rawSecondary = (appearance?.secondary_color || '').trim();

  const isLegacyPrimary = !rawPrimary || LEGACY_PRIMARY_DEFAULTS.has(rawPrimary.toLowerCase());
  const isLegacySecondary =
    !rawSecondary ||
    (isLegacyPrimary && LEGACY_SECONDARY_DEFAULTS.has(rawSecondary.toLowerCase()));

  return {
    primary: isLegacyPrimary ? BRAND_PALETTE.primary : rawPrimary,
    secondary: isLegacySecondary ? BRAND_PALETTE.secondary : rawSecondary,
  };
}
