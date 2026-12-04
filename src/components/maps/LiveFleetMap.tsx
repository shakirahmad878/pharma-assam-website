import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { UserRole, LocationTelemetryPoint, Doctor, DCRRecord, User } from '../../types';
import { TelemetryService } from '../../services/telemetryService';
import { SupabaseService } from '../../services/supabaseService';
import { AdminAnnouncementService } from '../../services/adminAnnouncementService';
import { AuthService } from '../../services/authService';
import { Badge } from '../common/Badge';
import {
  ShieldAlert,
  Battery,
  ShieldCheck,
  Navigation,
  Lock,
  Play,
  Pause,
  RotateCcw,
  Building2,
  MapPin,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';

interface LiveFleetMapProps {
  userRole: UserRole;
  telemetryLogs: LocationTelemetryPoint[];
  doctors?: Doctor[];
  dcrLogs?: DCRRecord[];
  users?: User[];
}

function isValidCoordinate(lat: unknown, lng: unknown): lat is number {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

function formatIST(iso: string | null | undefined): string {
  if (!iso) return 'No ping recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Invalid timestamp';
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d) + ' IST'
  );
}

function formatAgeLabel(ageMinutes: number | null): string {
  if (ageMinutes === null) return '';
  if (ageMinutes < 1) return 'just now';
  if (ageMinutes < 60) return `${ageMinutes} min ago`;
  const hrs = Math.floor(ageMinutes / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? 's' : ''} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days > 1 ? 's' : ''} ago`;
}

export const LiveFleetMap: React.FC<LiveFleetMapProps> = ({
  userRole,
  telemetryLogs: _propLogs,
  users = [],
}) => {
  const [hasSession, setHasSession] = useState<boolean>(Boolean(AdminAnnouncementService.getAccessToken()));
  const [authCode, setAuthCode] = useState<string>('NLCL-0002');
  const [authPin, setAuthPin] = useState<string>('');
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 2 | 4>(1);
  const [currentIndex, setCurrentIndex] = useState<number>(0);

  const [liveTelemetry, setLiveTelemetry] = useState<LocationTelemetryPoint[]>([]);
  const [totalTelemetryCount, setTotalTelemetryCount] = useState<number>(0);
  const [liveAttendance, setLiveAttendance] = useState<any[]>([]);
  const [liveVisits, setLiveVisits] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [selectedRepId, setSelectedRepId] = useState<string>('ALL');

  const canAccess =
    AuthService.canAccessTelemetry() ||
    userRole === 'SUPER_ADMIN' ||
    userRole === 'ADMIN' ||
    userRole === 'DIRECTOR' ||
    userRole === 'REGIONAL_MANAGER' ||
    userRole === 'AREA_MANAGER' ||
    userRole === 'HR_MANAGER';
  const checkResult = canAccess ? { success: true } : TelemetryService.getTelemetryLogs(userRole);

  const loadFleetData = useCallback(async () => {
    if (!AdminAnnouncementService.getAccessToken()) {
      setHasSession(false);
      return;
    }
    setLoading(true);
    setQueryError(null);
    try {
      const [telResult, att, visits] = await Promise.all([
        SupabaseService.fetchLocationTelemetryWithCount(100, selectedRepId),
        SupabaseService.fetchLiveAttendance(),
        SupabaseService.fetchVisits(),
      ]);
      setLiveTelemetry(telResult.logs);
      setTotalTelemetryCount(telResult.totalCount);
      setLiveAttendance(att);
      setLiveVisits(visits);
    } catch (err: any) {
      console.error('[LiveFleetMap] Failed to load live telemetry:', err);
      setQueryError('Unable to load live telemetry. Authentication or database access failed.');
      if (!AdminAnnouncementService.getAccessToken()) {
        setHasSession(false);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedRepId]);

  useEffect(() => {
    if (!hasSession || !checkResult.success) return;
    loadFleetData();
    const interval = setInterval(() => {
      loadFleetData();
    }, 30000);
    return () => clearInterval(interval);
  }, [hasSession, checkResult.success, loadFleetData]);

  // Chronological order (oldest -> newest) for Play Route timeline scrubber
  const orderedTelemetry = useMemo(() => [...liveTelemetry].reverse(), [liveTelemetry]);

  useEffect(() => {
    setCurrentIndex(Math.max(0, orderedTelemetry.length - 1));
    setIsPlaying(false);
  }, [orderedTelemetry.length, selectedRepId]);

  useEffect(() => {
    let timer: any;
    if (isPlaying && orderedTelemetry.length > 0) {
      timer = setInterval(() => {
        setCurrentIndex((prev) => {
          if (prev >= orderedTelemetry.length - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, 1800 / playbackSpeed);
    }
    return () => clearInterval(timer);
  }, [isPlaying, playbackSpeed, orderedTelemetry.length]);

  const handleAuthenticate = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    const res = await AdminAnnouncementService.authenticateWithPin(authCode, authPin);
    setAuthLoading(false);
    if (res.ok) {
      setAuthPin('');
      setHasSession(true);
    } else {
      setAuthError(res.error || 'Authentication failed. Please check your Employee Code and PIN.');
    }
  };

  const selectedUserObj = useMemo(
    () => users.find((u) => u.id === selectedRepId) || null,
    [users, selectedRepId]
  );

  // Telemetry point at scrubber position (defaults to newest = orderedTelemetry.length - 1)
  const currentLog = orderedTelemetry[currentIndex] || null;

  // Authoritative employee resolution: selected user OR owner of currentLog
  const resolvedUser = useMemo(() => {
    if (selectedUserObj) return selectedUserObj;
    if (currentLog?.userId) {
      return (
        users.find(
          (u) => u.id === currentLog.userId || u.employeeCode === currentLog.userId
        ) || null
      );
    }
    return null;
  }, [selectedUserObj, currentLog, users]);

  // Attendance strictly for the resolved employee (never mix Employee A with Employee B)
  const matchedAttendance = useMemo(() => {
    const empId = resolvedUser?.id || currentLog?.userId;
    const empCode = resolvedUser?.employeeCode;
    if (!empId && !empCode) return null;
    return (
      liveAttendance.find(
        (a) =>
          (empId && a.employee_id === empId) ||
          (empCode && a.employee_id === empCode)
      ) || null
    );
  }, [liveAttendance, resolvedUser, currentLog]);

  // Scoped doctor visits strictly for the resolved employee
  const employeeVisits = useMemo(() => {
    const empId = resolvedUser?.id || currentLog?.userId;
    const empCode = resolvedUser?.employeeCode;
    if (!empId && !empCode) return [];
    return liveVisits.filter(
      (v) =>
        (empId && (v.employee_id === empId || v.user_id === empId)) ||
        (empCode && (v.employee_code === empCode || v.employee_id === empCode))
    );
  }, [liveVisits, resolvedUser, currentLog]);

  // STRICT ACCESS CONTROL GUARD
  if (!checkResult.success) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-2xl mx-auto shadow-sm my-8">
        <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-4 border border-rose-100 text-rose-600">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h3 className="text-xl font-bold text-slate-900">Access Restricted (Admin Clearance Required)</h3>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed max-w-lg mx-auto">
          {(checkResult as any).error}
        </p>
        <div className="mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-slate-200 text-xs font-semibold">
          <Lock className="w-4 h-4 text-amber-400" />
          <span>Switch active role to Super Admin in the top-right navbar to view live telemetry.</span>
        </div>
      </div>
    );
  }

  // AUTHENTICATED SUPABASE SESSION GATE
  if (!hasSession) {
    return (
      <div className="neu-card p-6 border border-[#DCE4EB] bg-white max-w-md shadow-xs">
        <div className="flex items-center gap-2.5 mb-3">
          <Lock className="w-5 h-5 text-[#137F83]" />
          <h3 className="text-base font-bold text-[#10243A]">Authenticate Supabase Session</h3>
        </div>
        <p className="text-xs text-[#64748B] mb-4">
          Employee GPS telemetry is protected by Supabase Row-Level Security. Sign in with your Employee Code and 4-digit PIN to view live field locations.
        </p>
        <form onSubmit={handleAuthenticate} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1">Employee Code</label>
            <input
              type="text"
              value={authCode}
              onChange={(e) => setAuthCode(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white text-[#10243A]"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1">4-Digit PIN</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={authPin}
              onChange={(e) => setAuthPin(e.target.value)}
              placeholder="••••"
              className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white text-[#10243A]"
              required
            />
          </div>
          {authError && <p className="text-xs text-rose-600 font-semibold">{authError}</p>}
          <button
            type="submit"
            disabled={authLoading}
            className="px-4 py-2 bg-[#10243A] hover:bg-[#182F49] text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50"
          >
            {authLoading ? 'Authenticating...' : 'Connect Live Fleet Map'}
          </button>
        </form>
      </div>
    );
  }

  // Determine telemetry vs attendance fallback validity
  const hasValidTelemetryCoords =
    currentLog !== null && isValidCoordinate(currentLog.latitude, currentLog.longitude);
  const hasValidAttendanceCoords =
    !hasValidTelemetryCoords &&
    matchedAttendance !== null &&
    isValidCoordinate(matchedAttendance.latitude, matchedAttendance.longitude);

  const displayLat = hasValidTelemetryCoords
    ? currentLog!.latitude
    : hasValidAttendanceCoords
    ? Number(matchedAttendance.latitude)
    : null;
  const displayLng = hasValidTelemetryCoords
    ? currentLog!.longitude
    : hasValidAttendanceCoords
    ? Number(matchedAttendance.longitude)
    : null;

  const rawTimestamp = hasValidTelemetryCoords
    ? currentLog!.capturedAt
    : hasValidAttendanceCoords
    ? matchedAttendance.punch_in_timestamp || matchedAttendance.created_at
    : null;

  const parsedMs = rawTimestamp ? new Date(rawTimestamp).getTime() : NaN;
  const ageMinutes = Number.isFinite(parsedMs)
    ? Math.max(0, Math.round((Date.now() - parsedMs) / 60000))
    : null;

  // Deterministic status model
  type FleetStatus = 'ERROR' | 'ACTIVE' | 'STALE' | 'ATTENDANCE_FALLBACK' | 'OFFLINE';
  const fleetStatus: FleetStatus = queryError
    ? 'ERROR'
    : hasValidTelemetryCoords
    ? ageMinutes !== null && ageMinutes <= 25
      ? 'ACTIVE'
      : 'STALE'
    : hasValidAttendanceCoords
    ? 'ATTENDANCE_FALLBACK'
    : 'OFFLINE';

  const timeStr = formatIST(rawTimestamp);
  const ageStr = formatAgeLabel(ageMinutes);

  const batteryVal = hasValidTelemetryCoords
    ? currentLog!.batteryPercentage
    : hasValidAttendanceCoords
    ? matchedAttendance.battery_percentage ?? null
    : null;

  const displayRepName =
    resolvedUser?.name ||
    (selectedRepId === 'ALL'
      ? liveTelemetry.length === 0
        ? 'No active telemetry'
        : currentLog?.userId || 'Field Representative'
      : 'Selected Representative');
  const displayRepCode = resolvedUser?.employeeCode || currentLog?.userId || '';
  const displayTerritory = resolvedUser?.territoryName || 'Territory not assigned';

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl font-bold text-slate-900">Live GPS Field Fleet & Telemetry</h2>
            <Badge
              variant={
                fleetStatus === 'ACTIVE'
                  ? 'success'
                  : fleetStatus === 'STALE' || fleetStatus === 'ATTENDANCE_FALLBACK'
                  ? 'warning'
                  : fleetStatus === 'ERROR'
                  ? 'danger'
                  : 'neutral'
              }
              size="md"
            >
              {fleetStatus === 'ACTIVE'
                ? 'Active'
                : fleetStatus === 'STALE'
                ? 'Stale'
                : fleetStatus === 'ATTENDANCE_FALLBACK'
                ? 'Attendance Location'
                : fleetStatus === 'ERROR'
                ? 'Telemetry Unavailable'
                : 'Offline / Unavailable'}
            </Badge>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Authenticated Supabase GPS telemetry and employee-scoped visit verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedRepId}
            onChange={(e) => setSelectedRepId(e.target.value)}
            className="text-xs font-semibold bg-white border border-slate-300 text-slate-800 rounded-lg px-2.5 py-1.5 focus:ring-1 focus:ring-teal-500 cursor-pointer shadow-xs"
          >
            <option value="ALL">All Field Force ({users.length} Staff)</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.employeeCode || u.role})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={loadFleetData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-teal-600 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>RLS: <strong>Authenticated</strong></span>
          </div>
        </div>
      </div>

      {/* Explicit Query Error Banner */}
      {queryError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2.5 font-semibold">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{queryError}</span>
        </div>
      )}

      {/* Main Map & Route Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Visual Telemetry Canvas & Playback */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-slate-950 rounded-2xl border border-slate-800 p-6 text-white relative overflow-hidden shadow-xl min-h-[440px] flex flex-col justify-between">
            <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#0d9488_1px,transparent_1px)] [background-size:24px_24px] pointer-events-none"></div>

            {/* Top Overlay: Authoritative Employee & Coords */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 backdrop-blur-md p-3 rounded-xl border border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-3 h-3 rounded-full shrink-0 ${
                    fleetStatus === 'ACTIVE'
                      ? 'bg-emerald-500 animate-pulse'
                      : fleetStatus === 'STALE' || fleetStatus === 'ATTENDANCE_FALLBACK'
                      ? 'bg-amber-400'
                      : fleetStatus === 'ERROR'
                      ? 'bg-rose-500'
                      : 'bg-slate-500'
                  }`}
                ></div>
                <span className="text-xs font-bold text-slate-200 truncate">
                  {displayRepName}
                  {displayRepCode ? ` (${displayRepCode})` : ''}
                </span>
                <span className="text-[11px] text-slate-400 truncate">· {displayTerritory}</span>
              </div>

              <div className="flex items-center gap-3 text-xs font-mono flex-wrap">
                {displayLat !== null && displayLng !== null ? (
                  <span className="text-teal-400 font-semibold flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {displayLat.toFixed(5)}°, {displayLng.toFixed(5)}°
                  </span>
                ) : (
                  <span className="text-slate-400 font-semibold">Location unavailable</span>
                )}
                {batteryVal !== null && batteryVal !== undefined && (
                  <span className="text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800 flex items-center gap-1">
                    <Battery className="w-3 h-3" /> {batteryVal}%
                  </span>
                )}
              </div>
            </div>

            {/* Central Employee Telemetry Card */}
            <div className="relative z-10 my-auto py-6">
              <div className="max-w-md mx-auto bg-slate-900/95 border border-slate-700/80 rounded-2xl p-5 shadow-2xl backdrop-blur-md">
                {loading && liveTelemetry.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">Loading live telemetry from Supabase...</p>
                ) : fleetStatus === 'ERROR' ? (
                  <div className="text-center space-y-2 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400">
                      Telemetry Unavailable
                    </span>
                    <h4 className="text-base font-bold text-white">Unable to retrieve cloud telemetry</h4>
                    <p className="text-xs text-slate-400">{queryError}</p>
                  </div>
                ) : fleetStatus === 'OFFLINE' ? (
                  <div className="text-center space-y-2 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      ○ No active telemetry
                    </span>
                    <h4 className="text-base font-bold text-white">{displayRepName}</h4>
                    <p className="text-xs text-slate-400">
                      No GPS telemetry recorded for this employee.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider ${
                            fleetStatus === 'ACTIVE'
                              ? 'text-emerald-400'
                              : fleetStatus === 'ATTENDANCE_FALLBACK'
                              ? 'text-amber-300'
                              : 'text-amber-400'
                          }`}
                        >
                          {fleetStatus === 'ACTIVE'
                            ? '● Active GPS'
                            : fleetStatus === 'STALE'
                            ? '● Stale GPS'
                            : '● Attendance Location (Fallback)'}
                          {ageStr ? ` · ${ageStr}` : ''}
                        </span>
                        <h4 className="text-base font-bold text-white mt-0.5">{displayRepName}</h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Attendance:{' '}
                          <strong className="text-teal-300">
                            {matchedAttendance?.status || 'No recent punch'}
                          </strong>
                        </p>
                      </div>
                      {hasValidTelemetryCoords && (
                        <div className="text-right shrink-0">
                          <span className="text-xs font-mono text-slate-300 bg-slate-800 px-2 py-1 rounded">
                            Speed: {currentLog?.speedKmh ?? 0} km/h
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5">
                      <div className="text-slate-300 flex items-center gap-2">
                        <Navigation className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                        <span>
                          Lat: {displayLat!.toFixed(5)} · Lng: {displayLng!.toFixed(5)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
                        <span>
                          {hasValidTelemetryCoords ? 'Last GPS ping: ' : 'Attendance punch: '}
                          <strong className="text-slate-200">{timeStr}</strong>
                        </span>
                        {hasValidTelemetryCoords && currentLog?.accuracyMeters ? (
                          <span>Accuracy: ±{Math.round(currentLog.accuracyMeters)}m</span>
                        ) : null}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Bottom HUD Bar */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 backdrop-blur-md p-3 rounded-xl border border-slate-800 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-teal-400"></span>
                <span>
                  Scope: <strong>{selectedRepId === 'ALL' ? 'All Field Staff' : displayRepName}</strong>
                </span>
              </div>
              <span className="font-mono text-teal-400">
                {queryError ? 'Telemetry unavailable' : `${totalTelemetryCount.toLocaleString()} Cloud Telemetry Pings`}
              </span>
            </div>
          </div>

          {/* Replay Controls Card */}
          {liveTelemetry.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700">
                  Route Timeline Scrubber ({currentIndex + 1} / {liveTelemetry.length})
                </span>
                <span className="font-mono text-slate-500">{timeStr}</span>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(0, liveTelemetry.length - 1)}
                value={currentIndex}
                onChange={(e) => setCurrentIndex(parseInt(e.target.value, 10))}
                className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-teal-600"
              />

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      if (!isPlaying && currentIndex >= orderedTelemetry.length - 1) {
                        setCurrentIndex(0);
                      }
                      setIsPlaying(!isPlaying);
                    }}
                    className="flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {isPlaying ? 'Pause Replay' : 'Play Route'}
                  </button>

                  <button
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentIndex(Math.max(0, orderedTelemetry.length - 1));
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                    title="Jump to latest ping"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1 text-xs">
                  <span className="text-slate-400 mr-1">Speed:</span>
                  {([1, 2, 4] as const).map((spd) => (
                    <button
                      key={spd}
                      onClick={() => setPlaybackSpeed(spd)}
                      className={`px-2 py-0.5 rounded font-mono font-bold text-xs cursor-pointer ${
                        playbackSpeed === spd
                          ? 'bg-slate-900 text-teal-300'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Employee-Scoped Verified Doctor Stopovers */}
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-teal-600" />
                Verified Doctor Stopovers
              </h3>
              <Badge variant="success">
                {resolvedUser ? resolvedUser.employeeCode || 'Scoped' : 'Scoped'}
              </Badge>
            </div>

            {!resolvedUser ? (
              <div className="py-8 text-center text-slate-500 text-xs">
                Select an employee to view their verified doctor visits.
              </div>
            ) : employeeVisits.length === 0 ? (
              <div className="py-8 text-center text-slate-500 text-xs">
                No verified doctor visits for this employee.
              </div>
            ) : (
              <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                {employeeVisits.slice(0, 10).map((v: any) => (
                  <div key={v.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-bold text-slate-900 truncate">{v.doctor_name || 'Doctor Visit'}</h4>
                      <span className="font-bold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded text-[11px] shrink-0">
                        {v.is_geofence_verified ? 'Verified' : 'Logged'}
                      </span>
                    </div>
                    {v.clinic_name && (
                      <p className="text-slate-600 text-[11px] truncate">{v.clinic_name}</p>
                    )}
                    <p className="text-slate-500 text-[11px]">{formatIST(v.timestamp)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-900 text-white border border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-teal-400 text-xs font-bold">
              <ShieldCheck className="w-4 h-4" />
              <span>Telemetry Data Source</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {queryError
                ? 'Telemetry unavailable due to authentication or database error.'
                : liveTelemetry.length > 0
                ? totalTelemetryCount > liveTelemetry.length
                  ? `Displaying latest ${liveTelemetry.length} of ${totalTelemetryCount.toLocaleString()} live GPS telemetry records from Supabase.`
                  : `Displaying ${liveTelemetry.length} live GPS telemetry records from Supabase.`
                : 'No live GPS telemetry records available for this employee.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
