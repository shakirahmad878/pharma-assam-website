import React, { useState, useEffect, useMemo } from 'react';
import { UserRole, LocationTelemetryPoint, Doctor, DCRRecord, User } from '../../types';
import { TelemetryService } from '../../services/telemetryService';
import { SupabaseService } from '../../services/supabaseService';
import { AuthService } from '../../services/authService';
import { Badge } from '../common/Badge';
import {
  ShieldAlert,
  Battery,
  ShieldCheck,
  Navigation,
  Lock,
  Stethoscope,
  Play,
  Pause,
  RotateCcw,
  Building2,
  Layers,
  MapPin,
} from 'lucide-react';

interface LiveFleetMapProps {
  userRole: UserRole;
  telemetryLogs: LocationTelemetryPoint[];
  doctors?: Doctor[];
  dcrLogs?: DCRRecord[];
  users?: User[];
}

export const LiveFleetMap: React.FC<LiveFleetMapProps> = ({
  userRole,
  telemetryLogs,
  doctors = [],
  dcrLogs = [],
  users = [],
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 2 | 4>(1);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [showGeofenceCircles, setShowGeofenceCircles] = useState(true);
  const [liveAttendance, setLiveAttendance] = useState<any[]>([]);
  const [liveVisits, setLiveVisits] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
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

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    Promise.all([SupabaseService.fetchLiveAttendance(), SupabaseService.fetchVisits()])
      .then(([att, visits]) => {
        if (!mounted) return;
        if (Array.isArray(att)) setLiveAttendance(att);
        if (Array.isArray(visits)) setLiveVisits(visits);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Filter telemetry logs by selected rep (if not ALL)
  const filteredLogs = useMemo(() => {
    if (selectedRepId === 'ALL') return telemetryLogs;
    const targetUser = users.find((u) => u.id === selectedRepId);
    return telemetryLogs.filter(
      (t) =>
        t.userId === selectedRepId ||
        (targetUser?.employeeCode && t.userId === targetUser.employeeCode) ||
        (targetUser?.name && t.userName === targetUser.name)
    );
  }, [telemetryLogs, selectedRepId, users]);

  useEffect(() => {
    setCurrentIndex(Math.max(0, filteredLogs.length - 1));
    setIsPlaying(false);
  }, [filteredLogs.length, selectedRepId]);

  useEffect(() => {
    let timer: any;
    if (isPlaying && filteredLogs.length > 0) {
      timer = setInterval(() => {
        setCurrentIndex((prev) => {
          if (prev >= filteredLogs.length - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, 1800 / playbackSpeed);
    }
    return () => clearInterval(timer);
  }, [isPlaying, playbackSpeed, filteredLogs.length]);

  const matchedAttendance = useMemo(() => {
    if (selectedRepId === 'ALL') return liveAttendance[0] || null;
    const targetUser = users.find((u) => u.id === selectedRepId);
    return (
      liveAttendance.find(
        (a) =>
          a.employee_id === selectedRepId ||
          (targetUser?.employeeCode && a.employee_id === targetUser.employeeCode) ||
          (targetUser?.name && a.employee_name === targetUser.name)
      ) || null
    );
  }, [liveAttendance, selectedRepId, users]);

  // STRICT ACCESS CONTROL GUARD: Block non-admins from viewing employee locations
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

  const currentLog = filteredLogs[currentIndex] || filteredLogs[0] || null;

  const selectedUserObj = users.find((u) => u.id === selectedRepId) || null;
  const resolvedUser =
    selectedUserObj ||
    users.find(
      (u) =>
        (currentLog && (u.id === currentLog.userId || u.employeeCode === currentLog.userId)) ||
        (matchedAttendance && (u.id === matchedAttendance.employee_id || u.employeeCode === matchedAttendance.employee_id))
    ) ||
    null;

  const displayLat = currentLog?.latitude ?? matchedAttendance?.latitude ?? null;
  const displayLng = currentLog?.longitude ?? matchedAttendance?.longitude ?? null;
  const hasCoordinates = typeof displayLat === 'number' && typeof displayLng === 'number' && !Number.isNaN(displayLat) && !Number.isNaN(displayLng);

  const rawTimestamp = currentLog?.capturedAt || matchedAttendance?.created_at || null;
  const ageMinutes = rawTimestamp ? Math.round((Date.now() - new Date(rawTimestamp).getTime()) / 60000) : null;
  const locationFreshness = !hasCoordinates
    ? 'UNAVAILABLE'
    : ageMinutes !== null && ageMinutes <= 30
    ? 'LIVE'
    : 'LAST_KNOWN';

  const timeStr = rawTimestamp
    ? new Date(rawTimestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'No ping recorded';
  const batteryVal = currentLog?.batteryPercentage ?? matchedAttendance?.battery_percentage ?? null;

  const displayRepName =
    resolvedUser?.name ||
    matchedAttendance?.employee_name ||
    currentLog?.userName ||
    (selectedRepId === 'ALL' ? 'No active telemetry' : 'Selected Personnel');
  const displayTerritory = resolvedUser?.territoryName || currentLog?.territoryName || 'No territory assigned';

  const recentStopovers = liveVisits.length > 0 ? liveVisits.slice(0, 8) : dcrLogs.slice(0, 8);

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl font-bold text-slate-900">Live GPS Field Fleet & Geofence Intelligence</h2>
            <Badge variant={locationFreshness === 'LIVE' ? 'success' : locationFreshness === 'LAST_KNOWN' ? 'warning' : 'neutral'} size="md">
              {locationFreshness === 'LIVE'
                ? 'Live Telemetry (<30m)'
                : locationFreshness === 'LAST_KNOWN'
                ? 'Last Known Location'
                : 'Offline / Unavailable'}
            </Badge>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Live Supabase location telemetry (`location_telemetry` & `attendance`), route playback, and doctor visit verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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
            onClick={() => setShowGeofenceCircles(!showGeofenceCircles)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
              showGeofenceCircles
                ? 'bg-teal-50 text-teal-700 border-teal-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{showGeofenceCircles ? 'Geofences Visible' : 'Geofences Hidden'}</span>
          </button>

          <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Anti-Spoofing: <strong>Supabase Verified</strong></span>
          </div>
        </div>
      </div>

      {/* Main Map & Route Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Visual Map Canvas & Playback Canvas */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-slate-950 rounded-2xl border border-slate-800 p-6 text-white relative overflow-hidden shadow-xl min-h-[460px] flex flex-col justify-between">
            <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#0d9488_1px,transparent_1px)] [background-size:24px_24px] pointer-events-none"></div>

            {/* Top Overlay: Active Rep Status & Coords */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 backdrop-blur-md p-3 rounded-xl border border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-3 h-3 rounded-full shrink-0 ${
                    locationFreshness === 'LIVE'
                      ? 'bg-emerald-500 animate-pulse'
                      : locationFreshness === 'LAST_KNOWN'
                      ? 'bg-amber-400'
                      : 'bg-slate-500'
                  }`}
                ></div>
                <span className="text-xs font-bold text-slate-200 truncate">{displayRepName}</span>
                <span className="text-[11px] text-slate-400 truncate">({displayTerritory})</span>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono flex-wrap">
                {hasCoordinates ? (
                  <span className="text-teal-400 font-semibold flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {displayLat.toFixed(4)}° N, {displayLng.toFixed(4)}° E
                  </span>
                ) : (
                  <span className="text-slate-400 font-semibold">Location unavailable / Offline</span>
                )}
                <span className="text-slate-400">{timeStr}</span>
                {batteryVal !== null && batteryVal !== undefined && (
                  <span className="text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800 flex items-center gap-1">
                    <Battery className="w-3 h-3" /> {batteryVal}%
                  </span>
                )}
              </div>
            </div>

            {/* Middle Map Visualizer */}
            <div className="relative z-10 my-auto py-6">
              {showGeofenceCircles && doctors.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 max-w-xl mx-auto">
                  {doctors.slice(0, 2).map((doc) => {
                    const isRepAtThisDoc = currentLog?.nearbyDoctorId === doc.id && currentLog?.isWithinDoctorGeofence;
                    return (
                      <div
                        key={doc.id}
                        className={`p-2.5 rounded-xl border text-xs transition-all ${
                          isRepAtThisDoc
                            ? 'bg-emerald-950/80 border-emerald-500 shadow-lg shadow-emerald-500/20'
                            : 'bg-slate-900/70 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-200 flex items-center gap-1.5 truncate">
                            <Stethoscope className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                            <span className="truncate">{doc.name}</span>
                          </span>
                          <span className="text-[10px] text-teal-400 font-mono shrink-0">{doc.geofenceRadiusMeters || 100}m</span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1 truncate">{doc.clinicName}</p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Central Rep Position Card */}
              <div className="max-w-md mx-auto bg-slate-900/95 border border-slate-700/80 rounded-2xl p-5 shadow-2xl backdrop-blur-md">
                {loading ? (
                  <p className="text-xs text-slate-400 text-center py-4">Loading live telemetry from Supabase...</p>
                ) : !hasCoordinates ? (
                  <div className="text-center space-y-2 py-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Telemetry Status • Offline / Unavailable
                    </span>
                    <h4 className="text-base font-bold text-white">{displayRepName}</h4>
                    <p className="text-xs text-slate-400">
                      No GPS telemetry or attendance coordinates recorded for this selection yet.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-teal-400">
                          {locationFreshness === 'LIVE' ? 'Live Telemetry' : 'Last Known Telemetry'} • {filteredLogs.length} Pings
                        </span>
                        <h4 className="text-base font-bold text-white mt-0.5">{displayRepName}</h4>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Status:{' '}
                          <strong className="text-teal-300">
                            {matchedAttendance?.status || currentLog?.activityStatus || 'RECORDED'}
                          </strong>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-mono text-slate-300 bg-slate-800 px-2 py-1 rounded">
                          Speed: {currentLog?.speedKmh ?? 0} km/h
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5">
                      <div className="text-slate-300 flex items-center gap-2">
                        <Navigation className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                        <span>
                          Coordinates: {displayLat.toFixed(5)}, {displayLng.toFixed(5)} ({displayTerritory})
                        </span>
                      </div>
                      {(() => {
                        const rawTs = currentLog?.timestamp || matchedAttendance?.punch_in_timestamp;
                        const parsedMs = rawTs ? new Date(rawTs).getTime() : NaN;
                        const ageMin = Number.isFinite(parsedMs)
                          ? Math.max(0, Math.round((Date.now() - parsedMs) / 60000))
                          : null;
                        const isStale = ageMin !== null && ageMin > 25;
                        const acc = currentLog?.accuracyMeters ?? matchedAttendance?.accuracy_meters;
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
                            <span>
                              {acc ? `Accuracy: ±${Math.round(acc)}m` : 'Accuracy: --'} ·{' '}
                              {rawTs ? `Captured: ${new Date(rawTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Captured: --'}
                            </span>
                            <span className={`font-bold px-2 py-0.5 rounded ${isStale ? 'bg-amber-950 text-amber-300 border border-amber-700/60' : 'bg-teal-950 text-teal-300 border border-teal-700/50'}`}>
                              {ageMin !== null ? (isStale ? `STALE (${ageMin}m ago)` : `${ageMin}m ago`) : 'Age: --'}
                            </span>
                          </div>
                        );
                      })()}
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
                  Scope: <strong>{displayRepName}</strong>
                </span>
              </div>
              <span className="font-mono text-teal-400">
                {filteredLogs.length} Cloud Telemetry Pings
              </span>
            </div>
          </div>

          {/* Replay Controls Card */}
          {filteredLogs.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700">
                  Route Timeline Scrubber ({currentIndex + 1} / {filteredLogs.length})
                </span>
                <span className="font-mono text-slate-500">{timeStr}</span>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(0, filteredLogs.length - 1)}
                value={currentIndex}
                onChange={(e) => setCurrentIndex(parseInt(e.target.value, 10))}
                className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-teal-600"
              />

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setIsPlaying(!isPlaying)}
                    className="flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {isPlaying ? 'Pause Replay' : 'Play Route'}
                  </button>

                  <button
                    onClick={() => {
                      setIsPlaying(false);
                      setCurrentIndex(0);
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                    title="Reset timeline"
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

        {/* Right Column: Stopover Analytics & Doctor Meetings */}
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-teal-600" />
                Verified Doctor Stopovers
              </h3>
              <Badge variant="success">Live Visits</Badge>
            </div>

            {recentStopovers.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs">
                No doctor visit stopovers logged yet.
              </div>
            ) : (
              <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                {recentStopovers.map((item: any) => {
                  const name = item.doctor_name || item.clientName || 'Doctor Visit';
                  const time = item.timestamp
                    ? new Date(item.timestamp).toLocaleString()
                    : item.checkInTime || '';
                  const verified = item.is_geofence_verified ?? item.isGeofenceVerified ?? false;
                  return (
                    <div key={item.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-bold text-slate-900 truncate">{name}</h4>
                        <span className="font-bold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded text-[11px] shrink-0">
                          {verified ? 'Verified' : 'Logged'}
                        </span>
                      </div>
                      <p className="text-slate-500 text-[11px]">{time}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-900 text-white border border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-teal-400 text-xs font-bold">
              <ShieldCheck className="w-4 h-4" />
              <span>Telemetry Data Source</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {filteredLogs.length > 0
                ? `Displaying ${filteredLogs.length} live GPS telemetry records from Supabase.`
                : 'No live GPS telemetry records available for this filter.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
