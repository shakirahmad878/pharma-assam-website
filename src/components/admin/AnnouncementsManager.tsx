import React, { useState, useEffect, useRef, useMemo } from 'react';
import { User } from '../../types';
import {
  AdminAnnouncement,
  AdminAnnouncementService,
  AnnouncementPriority,
  AnnouncementTargetType,
} from '../../services/adminAnnouncementService';
import {
  Megaphone,
  Send,
  Trash2,
  Power,
  Lock,
  RefreshCw,
  Eye,
  Bell,
  Users,
  User as UserIcon,
  Shield,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';

interface AnnouncementsManagerProps {
  currentUser: User;
  users: User[];
}

type AdminCoreTargetType = 'ALL' | 'ROLE' | 'EMPLOYEE';

const ROLE_ORDER = ['MEDICAL_REP', 'REGIONAL_MANAGER', 'HR_MANAGER', 'DIRECTOR', 'SUPER_ADMIN'];

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getAnnouncementStatus(item: AdminAnnouncement): {
  label: 'Active' | 'Inactive' | 'Scheduled' | 'Expired';
  badgeClass: string;
} {
  if (!item.is_active) {
    return {
      label: 'Inactive',
      badgeClass: 'bg-slate-100 text-slate-600 border border-slate-200',
    };
  }
  const now = Date.now();
  if (item.expires_at && new Date(item.expires_at).getTime() <= now) {
    return {
      label: 'Expired',
      badgeClass: 'bg-amber-50 text-amber-700 border border-amber-200',
    };
  }
  if (item.scheduled_at && new Date(item.scheduled_at).getTime() > now) {
    return {
      label: 'Scheduled',
      badgeClass: 'bg-blue-50 text-blue-700 border border-blue-200',
    };
  }
  return {
    label: 'Active',
    badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  };
}

export const AnnouncementsManager: React.FC<AnnouncementsManagerProps> = ({ currentUser, users }) => {
  const [hasSession, setHasSession] = useState<boolean>(Boolean(AdminAnnouncementService.getAccessToken()));
  const [authCode, setAuthCode] = useState<string>(currentUser.employeeCode || 'NLCL-0002');
  const [authPin, setAuthPin] = useState<string>('');
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Modals
  const [viewingAnnouncement, setViewingAnnouncement] = useState<AdminAnnouncement | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<AdminAnnouncement | null>(null);

  // Active employees & dynamically available roles from live user data
  const activeUsers = useMemo(
    () => users.filter((u) => u.isActive !== false),
    [users]
  );

  const availableRoles = useMemo(() => {
    const roleSet = new Set<string>();
    activeUsers.forEach((u) => {
      if (u.role) roleSet.add(u.role);
    });
    const list = Array.from(roleSet);
    list.sort((a, b) => {
      const ia = ROLE_ORDER.indexOf(a);
      const ib = ROLE_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
    return list;
  }, [activeUsers]);

  // Form state
  const draftIdRef = useRef<string>(generateUuidV4());
  const submittingRef = useRef<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ title?: string; message?: string; schedule?: string; expiry?: string }>({});
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [title, setTitle] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [priority, setPriority] = useState<AnnouncementPriority>('NORMAL');
  const [targetType, setTargetType] = useState<AdminCoreTargetType>('ALL');
  const [targetEmployeeId, setTargetEmployeeId] = useState<string>('');
  const [targetRole, setTargetRole] = useState<string>('MEDICAL_REP');
  const [sendMode, setSendMode] = useState<'NOW' | 'SCHEDULE'>('NOW');
  const [scheduledAtInput, setScheduledAtInput] = useState<string>('');
  const [expiryMode, setExpiryMode] = useState<'NEVER' | 'SET'>('NEVER');
  const [expiresAtInput, setExpiresAtInput] = useState<string>('');

  // Keep selected role valid against live roles
  useEffect(() => {
    if (availableRoles.length > 0 && !availableRoles.includes(targetRole)) {
      setTargetRole(availableRoles[0]);
    }
  }, [availableRoles, targetRole]);

  // Keep selected employee valid against live users
  useEffect(() => {
    if (activeUsers.length > 0) {
      const exists = activeUsers.some((u) => u.id === targetEmployeeId);
      if (!targetEmployeeId || !exists) {
        setTargetEmployeeId(activeUsers[0].id);
      }
    } else {
      setTargetEmployeeId('');
    }
  }, [activeUsers, targetEmployeeId]);

  const selectedEmployee = useMemo(
    () => activeUsers.find((u) => u.id === targetEmployeeId) || null,
    [activeUsers, targetEmployeeId]
  );

  const roleRecipientCount = useMemo(
    () => activeUsers.filter((u) => u.role === targetRole).length,
    [activeUsers, targetRole]
  );

  const previewAudienceLabel = useMemo(() => {
    if (targetType === 'ALL') return 'All employees';
    if (targetType === 'ROLE') return targetRole || 'No role selected';
    if (selectedEmployee) {
      return `${selectedEmployee.name} (${selectedEmployee.employeeCode || selectedEmployee.id})`;
    }
    return 'Select an employee';
  }, [targetType, targetRole, selectedEmployee]);

  const resolveEmployeeDisplay = (ref: string | null): string => {
    if (!ref) return 'Unknown Employee';
    const match = users.find(
      (u) => u.id === ref || (u.employeeCode && u.employeeCode.toUpperCase() === ref.toUpperCase())
    );
    if (match) {
      return `${match.name} (${match.employeeCode || match.id})`;
    }
    return ref;
  };

  const resolveTargetLabel = (item: AdminAnnouncement): string => {
    if (item.target_type === 'ALL') return 'All Employees';
    if (item.target_type === 'ROLE') return `Role: ${item.target_role || '—'}`;
    if (item.target_type === 'EMPLOYEE') return resolveEmployeeDisplay(item.target_employee_id);
    if (item.target_type === 'TERRITORY') return `Territory: ${item.target_territory || '—'}`;
    if (item.target_type === 'HEADQUARTER') return `HQ: ${item.target_headquarter || '—'}`;
    return item.target_type;
  };

  const resolveCreatedByLabel = (createdBy: string): string => {
    const match = users.find(
      (u) => u.id === createdBy || (u.employeeCode && u.employeeCode.toUpperCase() === createdBy.toUpperCase())
    );
    if (match) {
      return `${match.name} (${match.employeeCode || createdBy})`;
    }
    return createdBy;
  };

  const loadAnnouncements = async () => {
    if (!AdminAnnouncementService.getAccessToken()) {
      setHasSession(false);
      return;
    }
    setLoadingList(true);
    setListError(null);
    try {
      const rows = await AdminAnnouncementService.fetchAnnouncements();
      setAnnouncements(rows);
    } catch (err: any) {
      setListError(err?.message || 'Unable to load announcements. Please try again.');
      if (!AdminAnnouncementService.getAccessToken()) {
        setHasSession(false);
      }
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    if (hasSession) {
      loadAnnouncements();
    }
  }, [hasSession]);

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

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    setFormError(null);
    setFormSuccess(null);
    const nextFieldErrors: { title?: string; message?: string; schedule?: string; expiry?: string } = {};

    if (!title.trim()) {
      nextFieldErrors.title = 'Title is required.';
    }
    if (!message.trim()) {
      nextFieldErrors.message = 'Message is required.';
    }

    let scheduledIso = new Date().toISOString();
    if (sendMode === 'SCHEDULE') {
      if (!scheduledAtInput) {
        nextFieldErrors.schedule = 'Please select a scheduled date and time.';
      } else {
        const parsedSched = new Date(scheduledAtInput);
        if (Number.isNaN(parsedSched.getTime())) {
          nextFieldErrors.schedule = 'Please enter a valid scheduled date and time.';
        } else {
          scheduledIso = parsedSched.toISOString();
        }
      }
    }

    let expiresIso: string | null = null;
    if (expiryMode === 'SET') {
      if (!expiresAtInput) {
        nextFieldErrors.expiry = 'Please select an expiry date and time.';
      } else {
        const parsedExp = new Date(expiresAtInput);
        if (Number.isNaN(parsedExp.getTime())) {
          nextFieldErrors.expiry = 'Please enter a valid expiry date and time.';
        } else if (parsedExp.getTime() <= new Date(scheduledIso).getTime()) {
          nextFieldErrors.expiry = 'Expiry time must be after the scheduled send time.';
        } else {
          expiresIso = parsedExp.toISOString();
        }
      }
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setFormError('Please fix the highlighted fields before publishing.');
      return;
    }

    if (targetType === 'EMPLOYEE' && !selectedEmployee) {
      setFormError('Unable to publish announcement. Please select a valid employee.');
      return;
    }
    if (targetType === 'ROLE' && (!targetRole || !availableRoles.includes(targetRole))) {
      setFormError('Unable to publish announcement. Please select a valid role.');
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setSubmitting(true);

    try {
      await AdminAnnouncementService.createAnnouncement({
        id: draftIdRef.current,
        title: title.trim(),
        message: message.trim(),
        priority,
        target_type: targetType as AnnouncementTargetType,
        target_employee_id: targetType === 'EMPLOYEE' && selectedEmployee ? selectedEmployee.id : null,
        target_role: targetType === 'ROLE' ? targetRole : null,
        target_territory: null,
        target_headquarter: null,
        scheduled_at: scheduledIso,
        expires_at: expiresIso,
        is_active: true,
        created_by: currentUser.employeeCode || currentUser.id,
      });

      draftIdRef.current = generateUuidV4();
      setTitle('');
      setMessage('');
      setSendMode('NOW');
      setScheduledAtInput('');
      setExpiryMode('NEVER');
      setExpiresAtInput('');
      setFormSuccess('Announcement published successfully.');
      await loadAnnouncements();
    } catch {
      setFormError('Unable to publish announcement. Please check the target and try again.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (item: AdminAnnouncement) => {
    setListError(null);
    setActionBusyId(item.id);
    try {
      await AdminAnnouncementService.toggleAnnouncementActive(item.id, !item.is_active);
      await loadAnnouncements();
    } catch (err: any) {
      setListError(err?.message || 'Unable to update announcement status. Please try again.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteItem) return;
    const targetId = confirmDeleteItem.id;
    setListError(null);
    setActionBusyId(targetId);
    try {
      await AdminAnnouncementService.deleteAnnouncement(targetId);
      setConfirmDeleteItem(null);
      if (viewingAnnouncement?.id === targetId) {
        setViewingAnnouncement(null);
      }
      await loadAnnouncements();
    } catch (err: any) {
      setListError(err?.message || 'Unable to delete announcement. Please try again.');
    } finally {
      setActionBusyId(null);
    }
  };

  if (!hasSession) {
    return (
      <div className="neu-card p-6 border border-[#DCE4EB] max-w-md">
        <div className="flex items-center gap-2.5 mb-3">
          <Lock className="w-5 h-5 text-[#0F766E]" />
          <h3 className="text-base font-bold text-[#10243A]">Authenticate Admin Session</h3>
        </div>
        <p className="text-xs text-[#64748B] mb-4">
          Sign in with your Supabase Admin/Manager PIN so announcements are published securely under your authenticated role.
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
          {authError && <p className="text-xs text-red-600 font-medium">{authError}</p>}
          <button
            type="submit"
            disabled={authLoading}
            className="px-4 py-2 bg-[#0F766E] text-white text-xs font-bold rounded-lg hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            {authLoading ? 'Authenticating...' : 'Connect Live Announcements'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Composer + Pre-Publish Preview */}
        <div className="xl:col-span-5 min-w-0 space-y-5">
          <div className="neu-card p-5 border border-[#DCE4EB]">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-[#0F766E] shrink-0" />
                <h3 className="text-base font-bold text-[#10243A]">Create Announcement</h3>
              </div>
              <span className="text-[11px] font-semibold text-[#64748B]">
                Live Supabase Sync
              </span>
            </div>

            <form onSubmit={handleCreateAnnouncement} noValidate className="space-y-4">
              {/* Title */}
              <div>
                <label htmlFor="announcement-title" className="block text-xs font-semibold text-[#475569] mb-1">
                  Title <span className="text-red-500">*</span>
                </label>
                <input
                  id="announcement-title"
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: undefined }));
                    if (formError) setFormError(null);
                  }}
                  placeholder="e.g. Important Tour Plan Reminder"
                  className={`w-full px-3 py-2 text-sm border rounded-lg bg-white text-[#10243A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 ${
                    fieldErrors.title ? 'border-red-400' : 'border-[#CBD5E1]'
                  }`}
                />
                {fieldErrors.title && (
                  <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.title}</p>
                )}
              </div>

              {/* Message */}
              <div>
                <label htmlFor="announcement-message" className="block text-xs font-semibold text-[#475569] mb-1">
                  Message <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="announcement-message"
                  rows={3}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    if (fieldErrors.message) setFieldErrors((prev) => ({ ...prev, message: undefined }));
                    if (formError) setFormError(null);
                  }}
                  placeholder="Please submit your upcoming Tour Plan."
                  className={`w-full px-3 py-2 text-sm border rounded-lg bg-white text-[#10243A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 ${
                    fieldErrors.message ? 'border-red-400' : 'border-[#CBD5E1]'
                  }`}
                />
                {fieldErrors.message && (
                  <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.message}</p>
                )}
              </div>

              {/* Priority & Target Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="announcement-priority" className="block text-xs font-semibold text-[#475569] mb-1">
                    Priority
                  </label>
                  <select
                    id="announcement-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as AnnouncementPriority)}
                    className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white text-[#10243A]"
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="IMPORTANT">Important</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="announcement-target-type" className="block text-xs font-semibold text-[#475569] mb-1">
                    Target Type
                  </label>
                  <select
                    id="announcement-target-type"
                    value={targetType}
                    onChange={(e) => setTargetType(e.target.value as AdminCoreTargetType)}
                    className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white text-[#10243A]"
                  >
                    <option value="ALL">ALL</option>
                    <option value="ROLE">ROLE</option>
                    <option value="EMPLOYEE">EMPLOYEE</option>
                  </select>
                </div>
              </div>

              {/* Target Audience Details */}
              {targetType === 'ALL' && (
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#DCE4EB] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#0F766E] shrink-0" />
                    <div>
                      <p className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">Audience</p>
                      <p className="text-xs font-bold text-[#10243A]">All employees</p>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-teal-50 text-[#0F766E] border border-teal-200">
                    {activeUsers.length} Active
                  </span>
                </div>
              )}

              {targetType === 'ROLE' && (
                <div className="space-y-2">
                  <label htmlFor="announcement-target-role" className="block text-xs font-semibold text-[#475569]">
                    Select Role
                  </label>
                  <select
                    id="announcement-target-role"
                    value={targetRole}
                    onChange={(e) => setTargetRole(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white text-[#10243A]"
                  >
                    {availableRoles.length === 0 ? (
                      <option value="">No active roles available</option>
                    ) : (
                      availableRoles.map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {targetType === 'EMPLOYEE' && (
                <div className="space-y-2">
                  <label htmlFor="announcement-target-employee" className="block text-xs font-semibold text-[#475569]">
                    Select Employee
                  </label>
                  <select
                    id="announcement-target-employee"
                    value={targetEmployeeId}
                    onChange={(e) => setTargetEmployeeId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white text-[#10243A]"
                  >
                    {activeUsers.length === 0 ? (
                      <option value="">No active employees available</option>
                    ) : (
                      activeUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} — {u.employeeCode || u.id} ({u.role})
                        </option>
                      ))
                    )}
                  </select>

                  {selectedEmployee && (
                    <div className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#DCE4EB] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <UserIcon className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                        <span className="font-bold text-[#10243A] truncate">{selectedEmployee.name}</span>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-white border border-[#DCE4EB] text-[#475569]">
                          {selectedEmployee.employeeCode || selectedEmployee.id}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-teal-50 text-[#0F766E] border border-teal-200">
                        {selectedEmployee.role}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Schedule & Expiry */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#DCE4EB] space-y-2">
                  <span className="block text-xs font-semibold text-[#475569]">Send:</span>
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-[#10243A] cursor-pointer">
                      <input
                        type="radio"
                        name="announcement-send-mode"
                        checked={sendMode === 'NOW'}
                        onChange={() => {
                          setSendMode('NOW');
                          if (fieldErrors.schedule) setFieldErrors((p) => ({ ...p, schedule: undefined }));
                        }}
                      />
                      Now
                    </label>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-[#10243A] cursor-pointer">
                      <input
                        type="radio"
                        name="announcement-send-mode"
                        checked={sendMode === 'SCHEDULE'}
                        onChange={() => setSendMode('SCHEDULE')}
                      />
                      Schedule
                    </label>
                  </div>
                  {sendMode === 'SCHEDULE' && (
                    <div>
                      <input
                        type="datetime-local"
                        aria-label="Scheduled Date and Time"
                        value={scheduledAtInput}
                        onChange={(e) => {
                          setScheduledAtInput(e.target.value);
                          if (fieldErrors.schedule) setFieldErrors((p) => ({ ...p, schedule: undefined }));
                        }}
                        className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#10243A]"
                      />
                      {fieldErrors.schedule && (
                        <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.schedule}</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#DCE4EB] space-y-2">
                  <span className="block text-xs font-semibold text-[#475569]">Expiry:</span>
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-[#10243A] cursor-pointer">
                      <input
                        type="radio"
                        name="announcement-expiry-mode"
                        checked={expiryMode === 'NEVER'}
                        onChange={() => {
                          setExpiryMode('NEVER');
                          setExpiresAtInput('');
                          if (fieldErrors.expiry) setFieldErrors((p) => ({ ...p, expiry: undefined }));
                        }}
                      />
                      Never
                    </label>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-[#10243A] cursor-pointer">
                      <input
                        type="radio"
                        name="announcement-expiry-mode"
                        checked={expiryMode === 'SET'}
                        onChange={() => setExpiryMode('SET')}
                      />
                      Set expiry
                    </label>
                  </div>
                  {expiryMode === 'SET' && (
                    <div>
                      <input
                        type="datetime-local"
                        aria-label="Expiry Date and Time"
                        value={expiresAtInput}
                        onChange={(e) => {
                          setExpiresAtInput(e.target.value);
                          if (fieldErrors.expiry) setFieldErrors((p) => ({ ...p, expiry: undefined }));
                        }}
                        className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#10243A]"
                      />
                      {fieldErrors.expiry && (
                        <p className="text-[11px] text-red-600 font-medium mt-1">{fieldErrors.expiry}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Pre-Publish Preview Card */}
              <div className="rounded-xl border border-[#DCE4EB] bg-white p-4 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                  <div className="flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                      RepPulse Notification
                    </span>
                  </div>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                      priority === 'URGENT'
                        ? 'bg-red-100 text-red-700'
                        : priority === 'IMPORTANT'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {priority}
                  </span>
                </div>
                <p className="text-sm font-bold text-[#10243A] break-words">
                  {title.trim() || 'Announcement title preview'}
                </p>
                <p className="text-xs text-[#475569] whitespace-pre-wrap break-words">
                  {message.trim() || 'Your announcement message will appear here before publishing.'}
                </p>
                <div className="pt-1.5 border-t border-[#F1F5F9] text-[11px] font-semibold text-[#0F766E]">
                  Audience: {previewAudienceLabel}
                </div>
              </div>

              {/* Targeting Summary */}
              <div className="p-3 rounded-xl bg-[#F1F6F8] border border-[#DCE4EB] text-xs space-y-1">
                {targetType === 'ALL' && (
                  <>
                    <p className="font-bold text-[#10243A]">Target: All Employees</p>
                    <p className="text-[#475569]">Recipients: {activeUsers.length}</p>
                  </>
                )}
                {targetType === 'ROLE' && (
                  <>
                    <p className="font-bold text-[#10243A]">Target: Role — {targetRole || '—'}</p>
                    <p className="text-[#475569]">Recipients: {roleRecipientCount}</p>
                  </>
                )}
                {targetType === 'EMPLOYEE' && (
                  <>
                    <p className="font-bold text-[#10243A]">
                      Target: {selectedEmployee ? selectedEmployee.name : 'No employee selected'}
                    </p>
                    {selectedEmployee && (
                      <p className="text-[#475569]">
                        Employee Code: {selectedEmployee.employeeCode || selectedEmployee.id} · Role: {selectedEmployee.role}
                      </p>
                    )}
                  </>
                )}
              </div>

              {formError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {formSuccess && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-2 text-xs text-emerald-700 font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F766E] text-white text-xs font-bold rounded-lg hover:opacity-90 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Publishing...' : 'Publish Announcement'}</span>
              </button>
            </form>
          </div>
        </div>

        {/* Live Announcements List */}
        <div className="xl:col-span-7 min-w-0 neu-card p-5 border border-[#DCE4EB]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-bold text-[#10243A]">Published Announcements</h3>
              <p className="text-xs text-[#64748B]">
                {announcements.length} {announcements.length === 1 ? 'announcement' : 'announcements'} in Supabase
              </p>
            </div>
            <button
              type="button"
              onClick={loadAnnouncements}
              disabled={loadingList}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] rounded-lg bg-white text-[#10243A] hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {listError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-semibold mb-3 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{listError}</span>
            </div>
          )}

          {loadingList ? (
            <div className="py-10 text-center text-xs text-[#64748B]">Loading announcements...</div>
          ) : announcements.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-[#CBD5E1] rounded-xl bg-[#F8FAFC]">
              <Megaphone className="w-6 h-6 text-[#94A3B8] mx-auto mb-2" />
              <p className="text-xs font-semibold text-[#475569]">No announcements published yet.</p>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                Use the composer on the left to publish your first announcement.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
              {announcements.map((item) => {
                const status = getAnnouncementStatus(item);
                const isBusy = actionBusyId === item.id;
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-xl border border-[#E2E8F0] bg-white flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#0F172A] break-words">{item.title}</span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                              item.priority === 'URGENT'
                                ? 'bg-red-100 text-red-700'
                                : item.priority === 'IMPORTANT'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {item.priority}
                          </span>
                          <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${status.badgeClass}`}>
                            {status.label}
                          </span>
                        </div>

                        <p className="text-xs text-[#475569] whitespace-pre-wrap break-words line-clamp-3">
                          {item.message}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setViewingAnnouncement(item)}
                          title="View"
                          aria-label={`View ${item.title}`}
                          className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-xs font-semibold text-[#10243A] flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#0F766E]" />
                          <span className="hidden sm:inline">View</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleActive(item)}
                          title={item.is_active ? 'Deactivate' : 'Activate'}
                          aria-label={`${item.is_active ? 'Deactivate' : 'Activate'} ${item.title}`}
                          className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                        >
                          <Power className={`w-4 h-4 ${item.is_active ? 'text-emerald-600' : 'text-slate-400'}`} />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteItem(item)}
                          title="Delete"
                          aria-label={`Delete ${item.title}`}
                          className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-red-50 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4 text-red-600" />
                        </button>
                      </div>
                    </div>

                    {/* Metadata Footer */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#F1F5F9] text-[11px] text-[#64748B]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Shield className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                        <span className="truncate">
                          <strong className="text-[#334155]">Target:</strong> {resolveTargetLabel(item)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <UserIcon className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                        <span className="truncate">
                          <strong className="text-[#334155]">By:</strong> {resolveCreatedByLabel(item.created_by)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Clock className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                        <span className="truncate">
                          <strong className="text-[#334155]">Created:</strong>{' '}
                          {new Date(item.created_at).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {(item.scheduled_at || item.expires_at) && (
                      <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[#64748B]">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          Scheduled: {new Date(item.scheduled_at).toLocaleString()}
                        </span>
                        {item.expires_at && (
                          <span>Expires: {new Date(item.expires_at).toLocaleString()}</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* View Announcement Modal */}
      {viewingAnnouncement && (
        <div className="fixed inset-0 z-50 bg-[#10243A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#DCE4EB] rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#10243A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#18A6A6]" />
                <span className="text-sm font-bold">Announcement Details</span>
              </div>
              <button
                type="button"
                onClick={() => setViewingAnnouncement(null)}
                className="p-1 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-[#10243A] break-words">
                  {viewingAnnouncement.title}
                </span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded font-bold ${getAnnouncementStatus(viewingAnnouncement).badgeClass}`}
                >
                  {getAnnouncementStatus(viewingAnnouncement).label}
                </span>
              </div>
              <p className="text-xs text-[#334155] whitespace-pre-wrap break-words bg-[#F8FAFC] p-3.5 rounded-xl border border-[#E2E8F0]">
                {viewingAnnouncement.message}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-[#475569]">
                <div>
                  <span className="font-semibold text-[#10243A]">Target:</span>{' '}
                  {resolveTargetLabel(viewingAnnouncement)}
                </div>
                <div>
                  <span className="font-semibold text-[#10243A]">Priority:</span>{' '}
                  {viewingAnnouncement.priority}
                </div>
                <div>
                  <span className="font-semibold text-[#10243A]">Created By:</span>{' '}
                  {resolveCreatedByLabel(viewingAnnouncement.created_by)}
                </div>
                <div>
                  <span className="font-semibold text-[#10243A]">Created At:</span>{' '}
                  {new Date(viewingAnnouncement.created_at).toLocaleString()}
                </div>
                <div>
                  <span className="font-semibold text-[#10243A]">Scheduled:</span>{' '}
                  {new Date(viewingAnnouncement.scheduled_at).toLocaleString()}
                </div>
                <div>
                  <span className="font-semibold text-[#10243A]">Expires:</span>{' '}
                  {viewingAnnouncement.expires_at
                    ? new Date(viewingAnnouncement.expires_at).toLocaleString()
                    : 'Never'}
                </div>
              </div>
              <div className="flex justify-end pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setViewingAnnouncement(null)}
                  className="px-4 py-2 rounded-lg bg-[#10243A] text-white text-xs font-bold hover:opacity-90 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteItem && (
        <div className="fixed inset-0 z-50 bg-[#10243A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#DCE4EB] rounded-2xl max-w-sm w-full shadow-2xl p-5 space-y-4">
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-[#10243A]">Delete this announcement?</h4>
              <p className="text-xs text-[#64748B]">
                &ldquo;{confirmDeleteItem.title}&rdquo; — This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={actionBusyId === confirmDeleteItem.id}
                onClick={() => setConfirmDeleteItem(null)}
                className="px-3.5 py-2 rounded-lg border border-[#CBD5E1] text-xs font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusyId === confirmDeleteItem.id}
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700 cursor-pointer disabled:opacity-50"
              >
                {actionBusyId === confirmDeleteItem.id ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
