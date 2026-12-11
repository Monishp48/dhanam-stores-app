import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Navigation, RotateCcw, Search, Store } from 'lucide-react';
import {
  DHANAM_STORE_COORDS,
  GMP_ATTRIBUTION_IDS,
  GOOGLE_MAPS_API_KEY,
  isGmpQuotaError,
  triggerGmpQuotaBanner,
  useAutocompleteSuggestions,
} from '../lib/googleMaps';

/**
 * Top-level Google Maps Platform APIProvider wrapper.
 * Falls back transparently if VITE_GOOGLE_MAPS_API_KEY is not configured.
 */
export function StoreMapsProvider({ children }: { children: ReactNode }) {
  if (!GOOGLE_MAPS_API_KEY) {
    return <>{children}</>;
  }
  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      language="en"
      region="IN"
      libraries={['marker', 'places', 'routes']}
    >
      {children}
    </APIProvider>
  );
}

export interface PlaceSelectionResult {
  address: string;
  lat: number | null;
  lng: number | null;
  pincode: string;
}

interface AddressAutocompleteFieldProps {
  placeholder?: string;
  onPlaceSelected: (place: PlaceSelectionResult) => void;
  className?: string;
}

/**
 * Places API (New) programmatic AutocompleteSuggestion search box paired with session tokens.
 */
export function AddressAutocompleteField({
  placeholder = 'Search street, area, or landmark via Google Maps...',
  onPlaceSelected,
  className = '',
}: AddressAutocompleteFieldProps) {
  const placesLib = useMapsLibrary('places');
  const apiStatus = useApiLoadingStatus();
  const [query, setQuery] = useState('');
  const [selecting, setSelecting] = useState(false);

  const { suggestions, isLoading, error, retry, resetSession } = useAutocompleteSuggestions(query, {
    includedRegionCodes: ['in'],
    locationBias: {
      center: DHANAM_STORE_COORDS,
      radius: 35000,
    },
  });

  if (!GOOGLE_MAPS_API_KEY || apiStatus === APILoadingStatus.AUTH_FAILURE || apiStatus === APILoadingStatus.FAILED) {
    return null;
  }

  const handleSelectSuggestion = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!placesLib || !suggestion.placePrediction) return;
    setSelecting(true);
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['formattedAddress', 'location', 'addressComponents'],
      });
      const formatted = place.formattedAddress || suggestion.placePrediction.text?.text || '';
      const loc = place.location;
      const lat = loc ? Number(loc.lat().toFixed(6)) : null;
      const lng = loc ? Number(loc.lng().toFixed(6)) : null;
      let pincode = '';
      if (Array.isArray(place.addressComponents)) {
        const postal = place.addressComponents.find((c) => c.types?.includes('postal_code'));
        if (postal?.longText) pincode = postal.longText;
      }
      setQuery('');
      resetSession();
      onPlaceSelected({ address: formatted, lat, lng, pincode });
    } catch (err) {
      if (isGmpQuotaError(err)) {
        triggerGmpQuotaBanner();
      }
      console.error('Place detail fetch halted:', err);
    } finally {
      setSelecting(false);
    }
  };

  return (
    <div className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          disabled={!placesLib || selecting}
          className="w-full h-8 pl-8 pr-8 text-xs border border-slate-300 rounded-lg bg-slate-50/70 focus:bg-white transition-colors"
        />
        {(isLoading || selecting) && (
          <Loader2 className="w-3.5 h-3.5 text-[#5B21B6] animate-spin absolute right-2.5" />
        )}
      </div>

      {error && (
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
          <span>Address suggestions temporarily unavailable.</span>
          <button
            type="button"
            onClick={retry}
            className="inline-flex items-center gap-1 font-semibold text-amber-900 hover:underline shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}

      {suggestions.length > 0 && (
        <ul className="absolute left-0 right-0 top-9 z-40 max-h-52 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100">
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handleSelectSuggestion(suggestion)}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-violet-50 hover:text-[#4C1D95] flex items-start gap-2 transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#5B21B6] shrink-0 mt-0.5" />
                  <span className="leading-snug">{pred.text.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function MapViewportSync({ center }: { center: google.maps.LatLngLiteral }) {
  const map = useMap();
  const prevKeyRef = useRef('');
  const key = `${center.lat.toFixed(5)},${center.lng.toFixed(5)}`;

  useEffect(() => {
    if (!map || prevKeyRef.current === key) return;
    prevKeyRef.current = key;
    map.panTo(center);
  }, [map, key, center]);

  return null;
}

interface DeliveryPinMapProps {
  lat: number | null;
  lng: number | null;
  storeName?: string;
  pinLabel?: string;
  heightClass?: string;
  onSelectCoordinates?: (lat: number, lng: number) => void;
}

/**
 * Interactive Google Map with AdvancedMarkerElement + InfoWindow for customer delivery pin picking.
 */
export function DeliveryPinMap({
  lat,
  lng,
  storeName = 'DHANAM STORES',
  pinLabel = 'Delivery Pin',
  heightClass = 'h-52',
  onSelectCoordinates,
}: DeliveryPinMapProps) {
  const apiStatus = useApiLoadingStatus();
  const [storeMarkerRef, storeMarker] = useAdvancedMarkerRef();
  const [pinMarkerRef, pinMarker] = useAdvancedMarkerRef();
  const [openInfo, setOpenInfo] = useState<'store' | 'delivery' | null>(null);

  if (!GOOGLE_MAPS_API_KEY) return null;
  if (apiStatus === APILoadingStatus.AUTH_FAILURE || apiStatus === APILoadingStatus.FAILED) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
        Interactive map preview could not load. Enter your address text or use coordinates directly.
      </div>
    );
  }

  const hasCustomerPin = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng);
  const activeCenter: google.maps.LatLngLiteral = hasCustomerPin
    ? { lat: Number(lat), lng: Number(lng) }
    : DHANAM_STORE_COORDS;

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-100">
      <div className={`w-full ${heightClass}`} style={{ minHeight: '190px' }}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={activeCenter}
          defaultZoom={hasCustomerPin ? 15 : 14}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
          onClick={(e) => {
            const pt = e.detail.latLng;
            if (!pt || !onSelectCoordinates) return;
            onSelectCoordinates(Number(pt.lat.toFixed(6)), Number(pt.lng.toFixed(6)));
          }}
        >
          <MapViewportSync center={activeCenter} />

          {/* Store Marker */}
          <AdvancedMarker
            ref={storeMarkerRef}
            position={DHANAM_STORE_COORDS}
            title={storeName}
            onClick={() => setOpenInfo('store')}
          >
            <Pin background="#5B21B6" borderColor="#4C1D95" glyphColor="#ffffff" scale={0.95} />
          </AdvancedMarker>
          {openInfo === 'store' && storeMarker && (
            <InfoWindow anchor={storeMarker} maxWidth={220} onCloseClick={() => setOpenInfo(null)}>
              <div className="text-xs text-slate-800 space-y-0.5">
                <p className="font-semibold text-[#4C1D95] flex items-center gap-1">
                  <Store className="w-3.5 h-3.5" />
                  {storeName}
                </p>
                <p className="text-[11px] text-slate-600">A.Kurumbapalayam, Cheyur Road – 641655</p>
              </div>
            </InfoWindow>
          )}

          {/* Customer Delivery Pin */}
          {hasCustomerPin && (
            <>
              <AdvancedMarker
                ref={pinMarkerRef}
                position={{ lat: Number(lat), lng: Number(lng) }}
                draggable={Boolean(onSelectCoordinates)}
                title={pinLabel}
                onClick={() => setOpenInfo('delivery')}
                onDragEnd={(e) => {
                  const pt = e.latLng;
                  if (!pt || !onSelectCoordinates) return;
                  onSelectCoordinates(Number(pt.lat().toFixed(6)), Number(pt.lng().toFixed(6)));
                }}
              >
                <Pin background="#b45309" borderColor="#78350f" glyphColor="#ffffff" />
              </AdvancedMarker>
              {openInfo === 'delivery' && pinMarker && (
                <InfoWindow anchor={pinMarker} maxWidth={220} onCloseClick={() => setOpenInfo(null)}>
                  <div className="text-xs text-slate-800 space-y-0.5">
                    <p className="font-semibold text-amber-900">{pinLabel}</p>
                    <p className="font-mono text-[11px] text-slate-600">
                      {Number(lat).toFixed(5)}, {Number(lng).toFixed(5)}
                    </p>
                  </div>
                </InfoWindow>
              )}
            </>
          )}
        </GoogleMap>
      </div>
      {onSelectCoordinates && (
        <div className="px-3 py-1.5 bg-white border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span>Click map or drag amber pin to fine-tune delivery spot.</span>
          {hasCustomerPin && (
            <span className="font-mono text-slate-700">
              {Number(lat).toFixed(5)}, {Number(lng).toFixed(5)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface RouteDetails {
  distanceMeters: number;
  durationMillis: number;
}

function serializeRouteEndpoint(value: string | google.maps.LatLngLiteral | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (value.lat != null && value.lng != null) return `${value.lat},${value.lng}`;
  return '';
}

function RoutePolylineOverlay({
  origin,
  destination,
  onSummary,
}: {
  origin: google.maps.LatLngLiteral;
  destination: string | google.maps.LatLngLiteral;
  onSummary: (summary: RouteDetails | null, errorMsg: string | null, loading: boolean) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;
  } | null>(null);
  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const onSummaryRef = useRef(onSummary);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    onSummaryRef.current = onSummary;
  });

  const originKey = serializeRouteEndpoint(origin);
  const destinationKey = serializeRouteEndpoint(destination);

  useEffect(() => {
    if (!originKey || !destinationKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onSummaryRef.current(null, null, false);
      return;
    }
    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originKey}->${destinationKey}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: originRef.current,
        destination: destinationRef.current,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };
      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onSummaryRef.current(null, null, true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (!routes || routes.length === 0) {
          onSummaryRef.current(null, 'No driving route found for this destination.', false);
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#5B21B6',
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const details: RouteDetails = {
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
        };
        onSummaryRef.current(details, null, false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (isGmpQuotaError(err)) {
          triggerGmpQuotaBanner();
        }
        console.error('Error computing delivery route:', err);
        onSummaryRef.current(
          null,
          err instanceof Error ? err.message : 'Unable to compute route right now.',
          false
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destinationKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

interface DeliveryRouteMapProps {
  destinationAddress: string;
  destinationLat?: number | null;
  destinationLng?: number | null;
  customerName?: string;
}

/**
 * Interactive Delivery Route Map powered by Routes API (Route.computeRoutes + createPolylines).
 */
export function DeliveryRouteMap({
  destinationAddress,
  destinationLat,
  destinationLng,
  customerName = 'Customer Destination',
}: DeliveryRouteMapProps) {
  const apiStatus = useApiLoadingStatus();
  const [routeSummary, setRouteSummary] = useState<RouteDetails | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
        Interactive route map unavailable. Use the Navigate Maps button above for Google Maps directions.
      </div>
    );
  }

  if (apiStatus === APILoadingStatus.AUTH_FAILURE || apiStatus === APILoadingStatus.FAILED) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
        Interactive route map could not load. Use the external Navigate Maps button to open turn-by-turn navigation.
      </div>
    );
  }

  const hasCoords =
    destinationLat !== null &&
    destinationLat !== undefined &&
    destinationLng !== null &&
    destinationLng !== undefined &&
    Number.isFinite(Number(destinationLat)) &&
    Number.isFinite(Number(destinationLng));

  const destination: string | google.maps.LatLngLiteral = hasCoords
    ? { lat: Number(destinationLat), lng: Number(destinationLng) }
    : destinationAddress.trim();

  if (!destination) return null;

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
      <div className="w-full h-56" style={{ minHeight: '220px' }}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={hasCoords ? (destination as google.maps.LatLngLiteral) : DHANAM_STORE_COORDS}
          defaultZoom={14}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
        >
          <AdvancedMarker position={DHANAM_STORE_COORDS} title="DHANAM STORES">
            <Pin background="#5B21B6" borderColor="#4C1D95" glyphColor="#ffffff" scale={0.9} />
          </AdvancedMarker>

          {hasCoords && (
            <AdvancedMarker position={destination as google.maps.LatLngLiteral} title={customerName}>
              <Pin background="#b45309" borderColor="#78350f" glyphColor="#ffffff" />
            </AdvancedMarker>
          )}

          <RoutePolylineOverlay
            origin={DHANAM_STORE_COORDS}
            destination={destination}
            onSummary={(details, err, loading) => {
              setRouteSummary(details);
              setRouteError(err);
              setRouteLoading(loading);
            }}
          />
        </GoogleMap>
      </div>

      <div className="px-3 py-2 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        {routeLoading ? (
          <span className="text-slate-500 flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5B21B6]" />
            Calculating delivery route...
          </span>
        ) : routeError ? (
          <span className="text-amber-800">{routeError}</span>
        ) : routeSummary ? (
          <div className="flex items-center gap-3 text-slate-700">
            <span className="inline-flex items-center gap-1 font-medium text-[#4C1D95]">
              <Navigation className="w-3.5 h-3.5" />
              {(routeSummary.distanceMeters / 1000).toFixed(2)} km
            </span>
            <span className="text-slate-300">·</span>
            <span className="font-mono font-semibold text-slate-900">
              {Math.max(1, Math.round(routeSummary.durationMillis / 60000))} mins ETA
            </span>
          </div>
        ) : (
          <span className="text-slate-500">Route from DHANAM STORES</span>
        )}
        <span className="text-[11px] text-slate-400">Driving route</span>
      </div>
    </div>
  );
}
