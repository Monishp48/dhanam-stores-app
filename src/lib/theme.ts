import type { StoreSettings } from '../types';

export const BRAND_PALETTE = {
  primary: '#B91C1C',
  primaryHover: '#991B1B',
  secondary: '#991B1B',
  secondaryHover: '#7F1D1D',
  background: '#F7F7F8',
  surface: '#FFFFFF',
  surfaceMuted: '#F4F4F5',
  accent: '#D97706',
  accentSoft: '#FEF3C7',
  success: '#16803C',
  warning: '#D97706',
  text: '#252525',
  textMuted: '#71717A',
  border: '#E4E4E7',
} as const;

const LEGACY_PRIMARY_DEFAULTS = new Set([
  '#5b21b6',
  '#4c1d95',
  '#7c3aed',
  '#6d28d9',
  '#174d35',
  '#113b29',
  '#12233e',
  '#0b172b',
]);
const LEGACY_SECONDARY_DEFAULTS = new Set([
  '#ea580c',
  '#c2410c',
  '#f97316',
  '#39865a',
  '#2e6e4a',
  '#0d7a6b',
  '#096154',
]);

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
