import { apiFetch } from './api';

export interface GeolocationCaptureResult {
  latitude: number;
  longitude: number;
  accuracy?: number;
  address: string;
  pincode: string;
  provider: string;
  geocodeError?: string;
}

function getPositionPromise(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function formatGeolocationError(err: GeolocationPositionError | any): string {
  const code = Number(err?.code || 0);
  if (code === 1) {
    return 'Location permission denied. Click the lock/location icon in your browser address bar, allow Location for this site, and retry.';
  }
  if (code === 2) {
    return 'Device location is currently unavailable (GPS/Wi-Fi signal not found). Turn on Location Services or enter your address manually.';
  }
  if (code === 3) {
    return 'Location request timed out. Move near a window or enter your delivery address manually.';
  }
  return err?.message || 'Unable to detect your current location.';
}

export async function captureCurrentLocationWithAddress(): Promise<GeolocationCaptureResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocation is not supported in this browser.');
  }

  let position: GeolocationPosition;
  try {
    position = await getPositionPromise({
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 15000,
    });
  } catch (firstErr: any) {
    // Only give up immediately if permission was explicitly denied (code 1)
    if (Number(firstErr?.code) === 1) {
      throw new Error(formatGeolocationError(firstErr));
    }
    // Retry with network/Wi-Fi coarse accuracy and longer timeout for laptops & indoor phones
    try {
      position = await getPositionPromise({
        enableHighAccuracy: false,
        timeout: 15000,
        maximumAge: 60000,
      });
    } catch (fallbackErr: any) {
      throw new Error(formatGeolocationError(fallbackErr));
    }
  }

  const latitude = Number(position.coords.latitude.toFixed(6));
  const longitude = Number(position.coords.longitude.toFixed(6));
  const accuracy = position.coords.accuracy ? Math.round(position.coords.accuracy) : undefined;

  try {
    const geo = await apiFetch<{
      formatted_address: string;
      pincode?: string;
      provider: string;
      quota_exceeded?: boolean;
    }>(`/api/geocode/reverse?lat=${encodeURIComponent(String(latitude))}&lng=${encodeURIComponent(String(longitude))}`);

    if (geo.quota_exceeded && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }

    return {
      latitude,
      longitude,
      accuracy,
      address: geo.formatted_address || '',
      pincode: geo.pincode || '',
      provider: geo.provider || 'reverse_geocode',
    };
  } catch (err: any) {
    const errText = String(err?.message || '').toUpperCase();
    if (
      err?.status === 429 ||
      errText.includes('QUOTA') ||
      errText.includes('RESOURCE_EXHAUSTED') ||
      errText.includes('OVER_QUERY_LIMIT')
    ) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
    return {
      latitude,
      longitude,
      accuracy,
      address: '',
      pincode: '',
      provider: 'gps_only',
      geocodeError:
        err?.message ||
        'GPS coordinates captured, but street address lookup could not resolve automatically. Please review or type your street landmark.',
    };
  }
}
