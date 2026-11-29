import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { StorageService, STORAGE_KEYS } from '../storageService';
import { SupabaseDbService } from '../supabase/supabaseDbService';
import { UserProfile, TelemetryLogPoint } from '../../types';

export const REPPULSE_TELEMETRY_TASK_NAME = 'REPPULSE_BACKGROUND_15MIN_LOCATION_TASK';

type BackgroundLocationTaskData = {
  locations?: Location.LocationObject[];
};

const isTaskDefinedSafe = (taskName: string): boolean => {
  try {
    return Boolean((TaskManager as any).isTaskDefined?.(taskName));
  } catch {
    return false;
  }
};

// Single owner of REPPULSE_BACKGROUND_15MIN_LOCATION_TASK
if (!isTaskDefinedSafe(REPPULSE_TELEMETRY_TASK_NAME)) {
  TaskManager.defineTask(
    REPPULSE_TELEMETRY_TASK_NAME,
    async ({
      data,
      error,
    }: {
      data?: BackgroundLocationTaskData;
      error?: { message?: string } | null;
    }) => {
      try {
        if (error) {
          console.error('[BackgroundTelemetry] Task error:', error.message || error);
          return;
        }

        const locations = data?.locations ?? [];
        if (locations.length === 0) {
          console.log('[BackgroundTelemetry] Task executed with no location');
          return;
        }

        const session = await StorageService.getItem<UserProfile | null>(
          STORAGE_KEYS.AUTH_SESSION,
          null
        );
        const authenticatedEmpId = session?.id || session?.employeeCode;
        if (!authenticatedEmpId) return;

        for (const loc of locations) {
          try {
            if (!loc?.coords) continue;

            const timestampIso = new Date(loc.timestamp || Date.now()).toISOString();
            const point: TelemetryLogPoint = {
              id: `tel_${authenticatedEmpId}_${Date.now()}`,
              employeeId: authenticatedEmpId,
              latitude: loc.coords.latitude,
              longitude: loc.coords.longitude,
              accuracyMeters: loc.coords.accuracy || 0,
              speedKmh: (loc.coords.speed || 0) * 3.6,
              batteryPercentage: 90,
              isMockLocation: loc.mocked || false,
              capturedAt: timestampIso,
              syncStatus: 'SYNCED',
            };

            console.log('[LocationTask] Location received for', authenticatedEmpId, {
              latitude: point.latitude,
              longitude: point.longitude,
              accuracy: point.accuracyMeters,
              timestamp: point.capturedAt,
            });

            // 1. Maintain local offline queue
            const queue = await StorageService.getItem<TelemetryLogPoint[]>(
              STORAGE_KEYS.TELEMETRY_QUEUE,
              []
            );
            queue.push(point);
            if (queue.length > 100) queue.shift();
            await StorageService.setItem(STORAGE_KEYS.TELEMETRY_QUEUE, queue);

            // 2. Real-time Append-only Cloud Telemetry to Supabase
            if (SupabaseDbService.isConnected()) {
              try {
                await SupabaseDbService.recordLocationTelemetry({
                  employee_id: authenticatedEmpId,
                  user_id: session?.id,
                  latitude: loc.coords.latitude,
                  longitude: loc.coords.longitude,
                  accuracy_meters: loc.coords.accuracy || 6,
                  altitude_meters: (loc.coords as any).altitude ?? undefined,
                  speed_mps: loc.coords.speed ?? undefined,
                  bearing_degrees: (loc.coords as any).heading ?? undefined,
                  battery_percentage: 90,
                  provider: loc.mocked ? 'mock' : 'fused',
                  source: 'SCHEDULED',
                  recorded_at: timestampIso,
                });

                // 3. Fulfill any pending on-demand manager location requests
                const pending = await SupabaseDbService.getPendingLocationRequests(
                  authenticatedEmpId
                );
                for (const req of pending) {
                  if (req.id) {
                    await SupabaseDbService.respondToLocationRequest(req.id);
                    console.log('[ManagerLocationRequest] Request completed:', req.id);
                  }
                }
              } catch (cloudErr) {
                console.warn('[BackgroundTelemetry] Cloud telemetry push error:', cloudErr);
              }
            }
          } catch (locationError) {
            console.error('[BackgroundTelemetry] Failed processing location:', locationError);
          }
        }
      } catch (taskError) {
        console.error('[BackgroundTelemetry] Fatal task handler error:', taskError);
      }
    }
  );
}

export class BackgroundTelemetryManager {
  private static isProcessingOnDemand = false;

  public static async isRegistered(): Promise<boolean> {
    try {
      return await TaskManager.isTaskRegisteredAsync(REPPULSE_TELEMETRY_TASK_NAME);
    } catch {
      return false;
    }
  }

  public static async startTracking(): Promise<{ success: boolean; message: string }> {
    try {
      const existingFg = await (Location as any).getForegroundPermissionsAsync?.();
      let fgGranted = existingFg?.status === 'granted';
      if (!fgGranted) {
        const { status: fg } = await Location.requestForegroundPermissionsAsync();
        fgGranted = fg === 'granted';
      }
      if (!fgGranted) {
        return {
          success: false,
          message: 'Foreground location permission required for field tracking.',
        };
      }

      const existingBg = await (Location as any).getBackgroundPermissionsAsync?.();
      let bgGranted = existingBg?.status === 'granted';
      if (!bgGranted) {
        const { status: bg } = await Location.requestBackgroundPermissionsAsync();
        bgGranted = bg === 'granted';
      }
      if (!bgGranted) {
        return {
          success: false,
          message:
            'Background location permission (Allow all the time) is required for 15-minute field telemetry.',
        };
      }

      const registered = await this.isRegistered();
      if (registered) {
        console.log('[BackgroundTelemetry] Task already registered');
      } else {
        await Location.startLocationUpdatesAsync(REPPULSE_TELEMETRY_TASK_NAME, {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 15 * 60 * 1000, // 15-minute target telemetry
          distanceInterval: 50, // 50m displacement
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: 'RepPulse Active Field Duty 🛰️',
            notificationBody:
              '15-minute background location telemetry active for field verification.',
            notificationColor: '#0D9488',
          },
        });
        console.log('[BackgroundTelemetry] Task registered');
      }

      // Check once for any explicit pending manager location request (no 20s polling loop)
      await this.processPendingLocationRequest();

      return {
        success: true,
        message: '15-Minute Background Telemetry successfully activated.',
      };
    } catch (err: any) {
      console.error('[BackgroundTelemetry] Failed to start tracking:', err);
      return {
        success: false,
        message: err?.message || 'Failed to start background telemetry.',
      };
    }
  }

  public static async stopTracking(): Promise<void> {
    try {
      const registered = await this.isRegistered();
      if (registered) {
        await Location.stopLocationUpdatesAsync(REPPULSE_TELEMETRY_TASK_NAME);
      }
      console.log('[BackgroundTelemetry] Task stopped');
    } catch (err) {
      console.warn('[BackgroundTelemetry] Failed to stop tracking:', err);
    }
  }

  /**
   * Processes explicit pending manager "Locate Now" requests with a single fresh GPS fix.
   * Does not run a permanent 20-second GPS polling loop.
   */
  public static async processPendingLocationRequest(): Promise<void> {
    if (this.isProcessingOnDemand) return;
    this.isProcessingOnDemand = true;
    try {
      const session = await StorageService.getItem<UserProfile | null>(
        STORAGE_KEYS.AUTH_SESSION,
        null
      );
      if (!session || !SupabaseDbService.isConnected()) return;

      const empId = session.id || session.employeeCode;
      if (!empId) return;

      const pending = await SupabaseDbService.getPendingLocationRequests(empId);
      if (!pending || pending.length === 0) return;

      console.log(
        `[ManagerLocationRequest] Processing ${pending.length} explicit pending request(s)`
      );

      const freshLoc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      }).catch(() => null);

      if (!freshLoc?.coords) {
        console.warn('[ManagerLocationRequest] Unable to acquire fresh GPS fix for request');
        return;
      }

      const timestampIso = new Date(freshLoc.timestamp || Date.now()).toISOString();

      await SupabaseDbService.recordLocationTelemetry({
        employee_id: empId,
        user_id: session.id,
        latitude: freshLoc.coords.latitude,
        longitude: freshLoc.coords.longitude,
        accuracy_meters: freshLoc.coords.accuracy || 6,
        altitude_meters: (freshLoc.coords as any).altitude ?? undefined,
        speed_mps: freshLoc.coords.speed ?? undefined,
        bearing_degrees: (freshLoc.coords as any).heading ?? undefined,
        battery_percentage: 90,
        provider: freshLoc.mocked ? 'mock' : 'fused',
        source: 'MANAGER_REQUEST',
        recorded_at: timestampIso,
      });

      for (const req of pending) {
        if (req.id) {
          await SupabaseDbService.respondToLocationRequest(req.id);
          console.log('[ManagerLocationRequest] Request completed:', req.id);
        }
      }
    } catch (err) {
      console.error('[ManagerLocationRequest] Request processing failed:', err);
    } finally {
      this.isProcessingOnDemand = false;
    }
  }

  /**
   * Preserved entry point for explicit single-shot on-demand request check.
   */
  public static startOnDemandRequestListener(): void {
    void this.processPendingLocationRequest();
  }
}
