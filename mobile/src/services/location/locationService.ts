import * as Location from 'expo-location';
import { Alert } from 'react-native';

export interface LocationResult {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  speedKmh: number;
  isMockLocation: boolean;
  timestamp: string;
}

export type LocationFailureCode =
  | 'PERMISSION_DENIED'
  | 'SERVICES_DISABLED'
  | 'TIMEOUT_OR_UNAVAILABLE'
  | 'ERROR';

export interface LocationDiagnosticResult {
  location: LocationResult | null;
  failureCode?: LocationFailureCode;
  errorMessage?: string;
}

export class LocationService {
  /**
   * Checks whether device-level location services / GPS is enabled.
   */
  public static async isLocationServicesEnabled(): Promise<boolean> {
    try {
      const status = await (Location as any).getProviderStatusAsync();
      return Boolean(status.locationServicesEnabled);
    } catch (err) {
      console.warn('[LocationService] Provider status check failed:', err);
      return true;
    }
  }

  /**
   * Requests foreground location permission from Android OS.
   * Checks status first to prevent Android 15/16/17 ActivityResultLauncher deadlock.
   */
  public static async requestForegroundPermission(): Promise<boolean> {
    try {
      const existing = await (Location as any).getForegroundPermissionsAsync?.();
      if (existing && existing.status === 'granted') {
        return true;
      }
      const reqPromise = Location.requestForegroundPermissionsAsync();
      const timeoutPromise = new Promise<{ status: string }>((res) =>
        setTimeout(() => res({ status: 'denied' }), 6000)
      );
      const { status } = await Promise.race([reqPromise, timeoutPromise]);
      return status === 'granted';
    } catch (err) {
      console.warn('[LocationService] Permission request failed:', err);
      return false;
    }
  }

  /**
   * Returns recent OS-cached GPS fix without starting a live hardware request.
   * Safe for modal/screen initialization on Android 14/15/16.
   */
  public static async getLastKnownLocationOnly(maxAgeMs: number = 300000): Promise<LocationResult | null> {
    try {
      const hasPermission = await this.requestForegroundPermission();
      if (!hasPermission) return null;
      const loc = await (Location as any).getLastKnownPositionAsync({ maxAge: maxAgeMs }).catch(() => null);
      if (!loc || !loc.coords) return null;
      const isMocked = Boolean(
        loc.mocked ||
        (loc as any).isFromMockProvider ||
        (loc as any).mock ||
        (loc.coords && (loc.coords as any).isMock)
      );
      return {
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        accuracyMeters: loc.coords.accuracy || 15,
        speedKmh: (loc.coords.speed || 0) * 3.6,
        isMockLocation: isMocked,
        timestamp: new Date(loc.timestamp || Date.now()).toISOString(),
      };
    } catch {
      return null;
    }
  }

  /**
   * Gets single GPS fix with structured failure diagnostics so callers can
   * distinguish permission denial, disabled location services, and timeouts.
   */
  public static async getCurrentLocationWithDiagnostics(options?: {
    timeoutMs?: number;
    forceFresh?: boolean;
    highAccuracy?: boolean;
  }): Promise<LocationDiagnosticResult> {
    try {
      console.log('[LOCATION_REQUEST_STARTED] Checking permissions & services...');
      const hasPermission = await this.requestForegroundPermission();
      console.log('[LOCATION_PERMISSION_STATUS]', hasPermission ? 'GRANTED' : 'DENIED');
      if (!hasPermission) {
        return {
          location: null,
          failureCode: 'PERMISSION_DENIED',
          errorMessage: 'Location permission denied. Enable location access and tap Retry.',
        };
      }

      const servicesEnabled = await this.isLocationServicesEnabled();
      console.log('[LOCATION_SERVICES_STATUS]', servicesEnabled ? 'ENABLED' : 'DISABLED');
      if (!servicesEnabled) {
        console.warn('[LocationService] Device location services are turned off.');
        return {
          location: null,
          failureCode: 'SERVICES_DISABLED',
          errorMessage: 'Device GPS / Location Services are turned off. Turn on Location and tap Retry.',
        };
      }

      const forceFresh = Boolean(options?.forceFresh);
      const useHighAccuracy = Boolean(options?.highAccuracy);
      const timeoutMs = options?.timeoutMs || (forceFresh && useHighAccuracy ? 15000 : 8000);
      let loc: Location.LocationObject | null = null;

      // 1. Unless forceFresh is requested, check recent accurate OS-cached position first
      if (!forceFresh) {
        try {
          const cached = await (Location as any).getLastKnownPositionAsync({ maxAge: 60000 }).catch(() => null);
          if (cached?.coords && (cached.coords.accuracy == null || cached.coords.accuracy <= 60)) {
            loc = cached;
          }
        } catch (e) {
          console.warn('[LocationService] getLastKnownPositionAsync check failed:', e);
        }
      }

      // 2. Request live position (High accuracy when explicitly requested, Balanced otherwise)
      if (!loc || !loc.coords) {
        const primaryAccuracy = useHighAccuracy ? Location.Accuracy.High : Location.Accuracy.Balanced;
        const getPrimaryPos = Location.getCurrentPositionAsync({
          accuracy: primaryAccuracy,
        }).catch((e) => {
          console.warn('[LocationService] Primary location accuracy failed:', e);
          return null;
        });

        const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
        loc = await Promise.race([getPrimaryPos, timeoutPromise]);

        // Fallback to Balanced only when forceFresh is NOT requested
        if ((!loc || !loc.coords) && useHighAccuracy && !forceFresh) {
          const getBalancedPos = Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          }).catch(() => null);
          const balancedTimeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000));
          loc = await Promise.race([getBalancedPos, balancedTimeout]);
        }
      }

      if (!loc || !loc.coords) {
        console.error('[LOCATION_RESULT] Failed: No location fix available.');
        return {
          location: null,
          failureCode: 'TIMEOUT_OR_UNAVAILABLE',
          errorMessage: 'GPS fix timed out. Step near a window or open sky and tap Retry.',
        };
      }

      // Detect if the location was supplied by a mock provider (Developer Options / Fake GPS)
      const isMocked = Boolean(
        loc.mocked ||
        (loc as any).isFromMockProvider ||
        (loc as any).mock ||
        (loc.coords && (loc.coords as any).isMock)
      );

      const result: LocationResult = {
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        accuracyMeters: loc.coords.accuracy || 10,
        speedKmh: (loc.coords.speed || 0) * 3.6,
        isMockLocation: isMocked,
        timestamp: new Date(loc.timestamp).toISOString()
      };

      console.log('[LOCATION_RESULT] SUCCESS:', {
        lat: result.latitude,
        lng: result.longitude,
        accuracy: result.accuracyMeters,
        isMock: result.isMockLocation
      });
      console.log('[LOCATION_ACCURACY]', `±${result.accuracyMeters}m`);

      return { location: result };
    } catch (err) {
      console.error('[LOCATION_RESULT] Failed to acquire current GPS fix:', err);
      return {
        location: null,
        failureCode: 'ERROR',
        errorMessage: 'Unable to read device GPS. Tap Retry.',
      };
    }
  }

  /**
   * Gets single GPS fix with timeout, accuracy validation,
   * modern Android fallback, and strict Anti-Mock / Fake GPS hardware verification.
   */
  public static async getCurrentLocation(options?: {
    timeoutMs?: number;
    forceFresh?: boolean;
    highAccuracy?: boolean;
  }): Promise<LocationResult | null> {
    const res = await this.getCurrentLocationWithDiagnostics(options);
    return res.location;
  }

  /**
   * Validates a location fix against fake/mock GPS spoofing.
   * If mock location is detected, displays a security alert and returns false.
   */
  /**
   * Reverse geocodes GPS coordinates to automatically detect Area/Street/Locality
   * based on device location and known pharmaceutical cluster geofences.
   */
  public static async reverseGeocodeArea(latitude: number, longitude: number): Promise<string> {
    // 1. Primary Engine: Device Native Google Play Geocoder (wrapped with timeout & safe catch)
    try {
      const geoPromise = (Location as any)
        .reverseGeocodeAsync({ latitude, longitude })
        .catch(() => null);
      const geoTimeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
      const addresses = await Promise.race([geoPromise, geoTimeout]);

      if (addresses && addresses.length > 0) {
        const addr = addresses[0];
        if (addr.formattedAddress && typeof addr.formattedAddress === 'string') {
          const cleaned = addr.formattedAddress.replace(/,?\s*India\s*$/i, '').trim();
          if (cleaned.length > 5) {
            return cleaned;
          }
        }

        const street = addr.street || addr.name || '';
        const locality = addr.subregion || addr.district || '';
        const city = addr.city || '';
        const state = addr.region || '';
        const pin = addr.postalCode || '';

        const parts: string[] = [];
        if (street) parts.push(street);
        if (locality && locality !== street && locality !== city) parts.push(locality);
        if (city && !parts.includes(city)) parts.push(city);
        if (state && !parts.includes(state)) parts.push(state);
        if (pin && !parts.includes(pin)) parts.push(pin);

        if (parts.length >= 2) {
          return parts.join(', ');
        }
      }
    } catch (err) {
      console.warn('[LocationService] Native reverse geocode fallback:', err);
    }

    // 2. Secondary Engine: OpenStreetMap / Nominatim fallback
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'RepPulse-Pharma-SFA/1.7' },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        const address = data.address || {};
        const road = address.road || address.pedestrian || address.residential || '';
        const area = address.suburb || address.neighbourhood || '';
        const city = address.city || address.town || address.county || '';
        const state = address.state || '';
        const pin = address.postcode || '';

        const parts: string[] = [];
        if (road) parts.push(road);
        if (area && area !== road && area !== city) parts.push(area);
        if (city && !parts.includes(city)) parts.push(city);
        if (state && !parts.includes(state)) parts.push(state);
        if (pin && !parts.includes(pin)) parts.push(pin);

        if (parts.length >= 2) {
          return parts.join(', ');
        }
      }
    } catch (netErr) {
      console.warn('[LocationService] Network reverse geocode fallback:', netErr);
    }

    return `Area near ${latitude.toFixed(4)}° N, ${longitude.toFixed(4)}° E`;
  }

  public static validateAuthenticGps(loc: LocationResult | null, actionName: string = 'this action'): boolean {
    if (!loc) {
      Alert.alert(
        'GPS Signal Required 🛰️',
        `Unable to acquire authentic satellite fix for ${actionName}. Please enable device GPS location services.`
      );
      return false;
    }

    if (loc.isMockLocation) {
      Alert.alert(
        '🚫 Fake GPS / Mock Location Blocked',
        `RepPulse Anti-Tamper Shield detected that your device is running a Mock Location App or Developer Mock GPS.\n\n` +
        `Using fake GPS to fake visits or attendance is strictly prohibited under company compliance policy.\n\n` +
        `👉 Action Required: Open Android Settings -> Developer Options -> Disable "Select mock location app", then retry with real GPS.`
      );
      return false;
    }

    return true;
  }
}

