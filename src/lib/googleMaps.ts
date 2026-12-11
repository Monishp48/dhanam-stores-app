import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';

export const GOOGLE_MAPS_API_KEY = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

export const DHANAM_STORE_COORDS: google.maps.LatLngLiteral = {
  lat: 11.1783,
  lng: 77.1297,
};

export const GMP_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

export function triggerGmpQuotaBanner() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

export function isGmpQuotaError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as any;
  const status = anyErr?.status ?? anyErr?.code ?? anyErr?.error?.status;
  if (status === 429 || status === 'RESOURCE_EXHAUSTED' || status === 'OVER_QUERY_LIMIT') {
    return true;
  }
  const msg = String(anyErr?.message || anyErr || '').toUpperCase();
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OVERQUOTAMAPERROR') ||
    msg.includes('QUOTAEXCEEDEDERROR') ||
    msg.includes('429')
  );
}

export type UseAutocompleteSuggestionsReturn = {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  resetSession: () => void;
};

function serializeLatLngVal(
  pt: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): string {
  if (!pt) return '';
  const lat = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const lng = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  return `${lat},${lng}`;
}

function serializeAutocompleteOptions(
  opts: Partial<google.maps.places.AutocompleteRequest>
): string {
  let biasKey = '';
  const b = opts.locationBias;
  if (b) {
    if (typeof b === 'string') {
      biasKey = b;
    } else if ('radius' in b && b.center) {
      biasKey = `c:${serializeLatLngVal(b.center)}:${b.radius}`;
    } else if ('getRadius' in b && typeof b.getRadius === 'function') {
      biasKey = `ci:${serializeLatLngVal(b.getCenter())}:${b.getRadius()}`;
    } else if ('getNorthEast' in b && typeof b.getNorthEast === 'function') {
      const ne = serializeLatLngVal(b.getNorthEast());
      const sw = serializeLatLngVal(b.getSouthWest());
      biasKey = `bi:${ne}:${sw}`;
    } else if ('east' in b) {
      biasKey = `b:${b.north},${b.south},${b.east},${b.west}`;
    } else if ('lat' in b) {
      biasKey = `p:${serializeLatLngVal(b)}`;
    }
  }
  let restrictKey = '';
  const r = opts.locationRestriction;
  if (r) {
    if ('east' in r) {
      restrictKey = `rb:${r.north},${r.south},${r.east},${r.west}`;
    } else if ('getNorthEast' in r && typeof r.getNorthEast === 'function') {
      const ne = serializeLatLngVal(r.getNorthEast());
      const sw = serializeLatLngVal(r.getSouthWest());
      restrictKey = `rbounds:${ne}:${sw}`;
    }
  }
  return [
    opts.language ?? '',
    opts.region ?? '',
    String(opts.inputOffset ?? ''),
    String(opts.futureOpeningBusinessesIncluded ?? ''),
    String(opts.pureServiceAreaBusinessesIncluded ?? ''),
    opts.includedPrimaryTypes?.join(',') ?? '',
    opts.includedRegionCodes?.join(',') ?? '',
    serializeLatLngVal(opts.origin),
    biasKey,
    restrictKey,
  ].join('|');
}

/**
 * Fetches debounced Places (New) autocomplete predictions with session-token
 * reuse, request-key deduplication, quota-exhaustion detection, and retry.
 */
export function useAutocompleteSuggestions(
  inputString: string,
  requestOptions: Partial<google.maps.places.AutocompleteRequest> = {}
): UseAutocompleteSuggestionsReturn {
  const placesLib = useMapsLibrary('places');

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const requestOptionsRef = useRef(requestOptions);

  useEffect(() => {
    requestOptionsRef.current = requestOptions;
  });

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();
  const optionsKey = serializeAutocompleteOptions(requestOptions);

  useEffect(() => {
    if (!placesLib || !GOOGLE_MAPS_API_KEY) return;

    if (trimmed.length < 3) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${optionsKey}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        ...requestOptionsRef.current,
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      };

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions || []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          if (isGmpQuotaError(err)) {
            triggerGmpQuotaBanner();
          }
          setError(err instanceof Error ? err : new Error(String(err)));
          console.error('Autocomplete request failed:', err);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, optionsKey, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return {
    suggestions,
    isLoading,
    error,
    retry,
    resetSession,
  };
}
