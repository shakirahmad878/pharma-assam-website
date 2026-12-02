import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { StorageService, STORAGE_KEYS } from '../storageService';
import { SupabaseDbService } from '../supabase/supabaseDbService';
import { UserProfile, TelemetryLogPoint, AttendanceRecord } from '../../types';
import { getBusinessDateStr } from '../../utils/dateUtils';

export const REPPULSE_TELEMETRY_TASK_NAME = 'REPPULSE_BACKGROUND_15MIN_LOCATION_TASK';
export const TELEMETRY_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes = 900 seconds
const ACTIVE_TELEMETRY_SESSION_KEY = '@REPPULSE_ACTIVE_TELEMETRY_SESSION_V1';

type BackgroundLocationTaskData = {
  locations?: Location.LocationObject[];
};

interface ActiveTelemetrySession {
  attendanceId: string;
  employeeId: string;
  startedAt: string;
}

const isTaskDefinedSafe = (taskName: string): boolean => {
  try {
    return Boolean((TaskManager as any).isTaskDefined?.(taskName));
  } catch {
    return false;
  }
};

export function isValidTelemetryLocation(loc: {
  coords?: { latitude?: number; longitude?: number; accuracy?: number | null };
  timestamp?: number;
}): boolean {
  const c = loc?.coords;
  if (!c) return false;
  const lat = c.latitude;
  const lng = c.longitude;
  const acc = c.accuracy;

  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) return false;
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  if (typeof acc !== 'number' || !Number.isFinite(acc) || acc <= 0) return false;

  const ts = loc.timestamp ?? Date.now();
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return false;
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return false;

  return true;
}

function fnv1a32(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Generates a deterministic UUID v4-formatted identifier from (employeeId, attendanceId, capturedAtIso)
 * so retries and duplicate background callbacks map to the exact same row ID in PostgreSQL.
 */
export function buildDeterministicTelemetryUuid(
  employeeId: string,
  attendanceId: string,
  capturedAtIso: string
): string {
  const input = `${employeeId}|${attendanceId}|${capturedAtIso}`;
  const p1 = fnv1a32(input, 0x811c9dc5).toString(16).padStart(8, '0');
  const p2 = fnv1a32(input + '|2', 0x9e3779b9).toString(16).padStart(8, '0');
  const p3 = fnv1a32(input + '|3', 0x85ebca6b).toString(16).padStart(8, '0');
  const p4 = fnv1a32(input + '|4', 0xc2b2ae35).toString(16).padStart(8, '0');
  const hex = `${p1}${p2}${p3}${p4}`;
  const v = '4' + hex.slice(13, 16);
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16) + hex.slice(17, 20);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${v}-${variant}-${hex.slice(20, 32)}`;
}

async function resolveActiveWorkSession(employeeId: string): Promise<ActiveTelemetrySession | null> {
  const stored = await StorageService.getItem<ActiveTelemetrySession | null>(
    ACTIVE_TELEMETRY_SESSION_KEY,
    null
  );
  if (stored && stored.attendanceId && stored.employeeId === employeeId) {
    return stored;
  }

  const today = getBusinessDateStr();
  const records = await StorageService.getItem<AttendanceRecord[]>(STORAGE_KEYS.ATTENDANCE_LOCAL, []);
  const active = records.find(
    (r) => r.date === today && r.employeeId === employeeId && r.status === 'PUNCHED_IN'
  );
  if (!active) return null;

  const session: ActiveTelemetrySession = {
    attendanceId: active.id,
    employeeId,
    startedAt: active.punchInTimestamp,
  };
  await StorageService.setItem(ACTIVE_TELEMETRY_SESSION_KEY, session);
  return session;
}

// Single top-level owner of REPPULSE_BACKGROUND_15MIN_LOCATION_TASK (survives headless Android wakeups)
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
          return;
        }

        const session = await StorageService.getItem<UserProfile | null>(
          STORAGE_KEYS.AUTH_SESSION,
          null
        );
        const authenticatedEmpId = session?.id || session?.employeeCode;
        if (!authenticatedEmpId) {
          await BackgroundTelemetryManager.stopTracking();
          return;
        }

        const workSession = await resolveActiveWorkSession(authenticatedEmpId);
        if (!workSession) {
          // Work session ended or invalid: stop tracking cleanly
          await BackgroundTelemetryManager.stopTracking();
          return;
        }

        const queue = await StorageService.getItem<TelemetryLogPoint[]>(
          STORAGE_KEYS.TELEMETRY_QUEUE,
          []
        );

        for (const loc of locations) {
          try {
            if (!isValidTelemetryLocation(loc)) {
              console.warn('[BackgroundTelemetry] Rejected invalid GPS fix');
              continue;
            }

            const timestampIso = new Date(loc.timestamp || Date.now()).toISOString();
            const deterministicId = buildDeterministicTelemetryUuid(
              authenticatedEmpId,
              workSession.attendanceId,
              timestampIso
            );

            // Idempotent local deduplication
            if (queue.some((q) => q.id === deterministicId)) {
              continue;
            }

            const point: TelemetryLogPoint = {
              id: deterministicId,
              employeeId: authenticatedEmpId,
              attendanceId: workSession.attendanceId,
              latitude: loc.coords.latitude,
              longitude: loc.coords.longitude,
              accuracyMeters: loc.coords.accuracy || 0,
              speedKmh: Math.max(0, (loc.coords.speed || 0) * 3.6),
              batteryPercentage: 90,
              isMockLocation: Boolean(loc.mocked),
              capturedAt: timestampIso,
              attempts: 0,
              syncStatus: 'PENDING',
            };

            queue.push(point);
            if (queue.length > 250) {
              // Drop oldest already-synced points first
              const syncedIdx = queue.findIndex((q) => q.syncStatus === 'SYNCED');
              if (syncedIdx >= 0) queue.splice(syncedIdx, 1);
              else queue.shift();
            }
          } catch (locationError) {
            console.error('[BackgroundTelemetry] Failed processing location:', locationError);
          }
        }

        await StorageService.setItem(STORAGE_KEYS.TELEMETRY_QUEUE, queue);
        await BackgroundTelemetryManager.flushTelemetryQueue();

        if (SupabaseDbService.isConnected()) {
          try {
            const pendingReqs = await SupabaseDbService.getPendingLocationRequests(authenticatedEmpId);
            for (const req of pendingReqs) {
              if (req.id) {
                await SupabaseDbService.respondToLocationRequest(req.id);
              }
            }
          } catch {}
        }
      } catch (taskError) {
        console.error('[BackgroundTelemetry] Fatal task handler error:', taskError);
      }
    }
  );
}

export class BackgroundTelemetryManager {
  private static isProcessingOnDemand = false;
  private static isFlushingQueue = false;

  public static async isRegistered(): Promise<boolean> {
    try {
      return await TaskManager.isTaskRegisteredAsync(REPPULSE_TELEMETRY_TASK_NAME);
    } catch {
      return false;
    }
  }

  public static async flushTelemetryQueue(): Promise<{ synced: number; failed: number; pending: number }> {
    if (this.isFlushingQueue) {
      return { synced: 0, failed: 0, pending: 0 };
    }
    this.isFlushingQueue = true;

    let synced = 0;
    let failed = 0;
    let pending = 0;

    try {
      const queue = await StorageService.getItem<TelemetryLogPoint[]>(
        STORAGE_KEYS.TELEMETRY_QUEUE,
        []
      );
      if (queue.length === 0) return { synced: 0, failed: 0, pending: 0 };

      let changed = false;
      const nowMs = Date.now();

      for (const point of queue) {
        if (point.syncStatus === 'SYNCED' || point.syncStatus === 'FAILED') {
          continue;
        }
        if (point.nextRetryAt && nowMs < point.nextRetryAt) {
          pending++;
          continue;
        }
        if (!SupabaseDbService.isConnected()) {
          pending++;
          continue;
        }

        point.syncStatus = 'SYNCING';
        const res = await SupabaseDbService.recordLocationTelemetryWithResult({
          id: point.id,
          employee_id: point.employeeId,
          user_id: point.employeeId,
          attendance_id: point.attendanceId,
          tracking_session_id: point.attendanceId,
          latitude: point.latitude,
          longitude: point.longitude,
          accuracy_meters: point.accuracyMeters,
          speed_mps: point.speedKmh / 3.6,
          battery_percentage: point.batteryPercentage,
          provider: point.isMockLocation ? 'mock' : 'fused',
          is_mock_location: point.isMockLocation,
          source: 'SCHEDULED',
          recorded_at: point.capturedAt,
        });

        if (res.ok) {
          point.syncStatus = 'SYNCED';
          delete point.nextRetryAt;
          delete point.lastError;
          synced++;
          changed = true;
        } else {
          point.attempts = (point.attempts || 0) + 1;
          point.lastError = res.error || 'Telemetry sync failed';
          if (!res.retryable) {
            point.syncStatus = 'FAILED';
            failed++;
          } else {
            const backoffMs = Math.min(300000, 10000 * Math.pow(2, Math.max(0, point.attempts - 1)));
            point.nextRetryAt = Date.now() + backoffMs;
            point.syncStatus = 'PENDING';
            pending++;
          }
          changed = true;
        }
      }

      if (changed) {
        await StorageService.setItem(STORAGE_KEYS.TELEMETRY_QUEUE, queue);
      }
      return { synced, failed, pending };
    } finally {
      this.isFlushingQueue = false;
    }
  }

  public static async startTracking(attendanceId?: string): Promise<{ success: boolean; message: string }> {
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
            'Background location permission ("Allow all the time") is required for 15-minute field telemetry. Please enable it in App Settings if battery optimization restricts background tracking.',
        };
      }

      const session = await StorageService.getItem<UserProfile | null>(
        STORAGE_KEYS.AUTH_SESSION,
        null
      );
      const empId = session?.id || session?.employeeCode;
      if (empId && attendanceId) {
        await StorageService.setItem(ACTIVE_TELEMETRY_SESSION_KEY, {
          attendanceId,
          employeeId: empId,
          startedAt: new Date().toISOString(),
        });
      }

      const registered = await this.isRegistered();
      if (registered) {
        console.log('[BackgroundTelemetry] Task already registered');
      } else {
        await Location.startLocationUpdatesAsync(REPPULSE_TELEMETRY_TASK_NAME, {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: TELEMETRY_INTERVAL_MS,
          deferredUpdatesInterval: TELEMETRY_INTERVAL_MS,
          distanceInterval: 0, // Allow 15-minute updates even when stationary at clinic
          pausesUpdatesAutomatically: false,
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: 'RepPulse Field Duty Active',
            notificationBody: 'RepPulse is tracking your work location',
            notificationColor: '#0D9488',
          },
        });
        console.log('[BackgroundTelemetry] 15-minute background task registered');
      }

      // Check once for any explicit pending manager location request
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
      await this.flushTelemetryQueue().catch(() => {});
      await StorageService.setItem(ACTIVE_TELEMETRY_SESSION_KEY, null);
      const registered = await this.isRegistered();
      if (registered) {
        await Location.stopLocationUpdatesAsync(REPPULSE_TELEMETRY_TASK_NAME);
      }
      console.log('[BackgroundTelemetry] Task stopped');
    } catch (err) {
      console.warn('[BackgroundTelemetry] Failed to stop tracking:', err);
    }
  }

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

      const freshLoc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      }).catch(() => null);

      if (!freshLoc || !isValidTelemetryLocation(freshLoc)) {
        return;
      }

      const workSession = await resolveActiveWorkSession(empId);
      const timestampIso = new Date(freshLoc.timestamp || Date.now()).toISOString();
      const deterministicId = buildDeterministicTelemetryUuid(
        empId,
        workSession?.attendanceId || 'on_demand',
        timestampIso
      );

      await SupabaseDbService.recordLocationTelemetryWithResult({
        id: deterministicId,
        employee_id: empId,
        user_id: session.id,
        attendance_id: workSession?.attendanceId,
        tracking_session_id: workSession?.attendanceId,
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
        }
      }
    } catch (err) {
      console.error('[ManagerLocationRequest] Request processing failed:', err);
    } finally {
      this.isProcessingOnDemand = false;
    }
  }

  public static startOnDemandRequestListener(): void {
    void this.processPendingLocationRequest();
  }
}
