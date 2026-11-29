import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  BackgroundTelemetryManager,
  REPPULSE_TELEMETRY_TASK_NAME,
} from './location/backgroundTelemetry';

export const BACKGROUND_LOCATION_TASK = REPPULSE_TELEMETRY_TASK_NAME;

export interface OfflineLocationPing {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  speedKmh: number;
  isMockLocation: boolean;
  capturedAt: string;
}

export async function appendOfflineLocationPing(ping: OfflineLocationPing): Promise<void> {
  try {
    const stored = await AsyncStorage.getItem('OFFLINE_LOCATION_QUEUE');
    const queue = stored ? JSON.parse(stored) : [];
    queue.push(ping);
    await AsyncStorage.setItem('OFFLINE_LOCATION_QUEUE', JSON.stringify(queue));
  } catch (err) {
    console.error('[LocationWorker] Failed to store background location ping:', err);
  }
}

export class MobileLocationManager {
  public static async startBackgroundTracking(): Promise<boolean> {
    const res = await BackgroundTelemetryManager.startTracking();
    return res.success;
  }

  public static async stopBackgroundTracking(): Promise<void> {
    await BackgroundTelemetryManager.stopTracking();
  }
}
