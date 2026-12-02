import React, { useState, useEffect, useRef } from 'react';
import { User } from '../../types';
import {
  AdminAnnouncement,
  AdminAnnouncementService,
  AnnouncementPriority,
  AnnouncementTargetType,
} from '../../services/adminAnnouncementService';
import { Megaphone, Send, Trash2, Power, Lock, RefreshCw } from 'lucide-react';

interface AnnouncementsManagerProps {
  currentUser: User;
  users: User[];
}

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

export const AnnouncementsManager: React.FC<AnnouncementsManagerProps> = ({ currentUser, users }) => {
  const [hasSession, setHasSession] = useState<boolean>(Boolean(AdminAnnouncementService.getAccessToken()));
  const [authCode, setAuthCode] = useState<string>(currentUser.employeeCode || 'NLCL-0002');
  const [authPin, setAuthPin] = useState<string>('');
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);

  // Form state
  const draftIdRef = useRef<string>(generateUuidV4());
  const submittingRef = useRef<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [title, setTitle] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [priority, setPriority] = useState<AnnouncementPriority>('NORMAL');
  const [targetType, setTargetType] = useState<AnnouncementTargetType>('ALL');
  const [targetEmployeeId, setTargetEmployeeId] = useState<string>(users[0]?.id || '');
  const [targetRole, setTargetRole] = useState<string>('MEDICAL_REP');
  const [targetTerritory, setTargetTerritory] = useState<string>('');
  const [targetHeadquarter, setTargetHeadquarter] = useState<string>('');
  const [sendNow, setSendNow] = useState<boolean>(true);
  const [scheduledAtInput, setScheduledAtInput] = useState<string>('');
  const [expiresAtInput, setExpiresAtInput] = useState<string>('');
  const [isActive, setIsActive] = useState<boolean>(true);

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
      setListError(err?.message || 'Failed to load announcements.');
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
      setAuthError(res.error || 'Authentication failed.');
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    setFormError(null);
    setFormSuccess(null);

    if (!title.trim()) {
      setFormError('Title is required.');
      return;
    }
    if (!message.trim()) {
      setFormError('Message is required.');
      return;
    }

    let scheduledIso = new Date().toISOString();
    if (!sendNow) {
      if (!scheduledAtInput) {
        setFormError('Please select a scheduled date/time or choose Send Now.');
        return;
      }
      const parsedSched = new Date(scheduledAtInput);
      if (Number.isNaN(parsedSched.getTime())) {
        setFormError('Invalid scheduled date/time.');
        return;
      }
      scheduledIso = parsedSched.toISOString();
    }

    let expiresIso: string | null = null;
    if (expiresAtInput) {
      const parsedExp = new Date(expiresAtInput);
      if (Number.isNaN(parsedExp.getTime())) {
        setFormError('Invalid expiry date/time.');
        return;
      }
      if (parsedExp.getTime() <= new Date(scheduledIso).getTime()) {
        setFormError('Expiry time must be after scheduled time.');
        return;
      }
      expiresIso = parsedExp.toISOString();
    }

    if (targetType === 'EMPLOYEE' && !targetEmployeeId.trim()) {
      setFormError('Please select a target employee.');
      return;
    }
    if (targetType === 'ROLE' && !targetRole.trim()) {
      setFormError('Please select a target role.');
      return;
    }
    if (targetType === 'TERRITORY' && !targetTerritory.trim()) {
      setFormError('Please enter a target territory.');
      return;
    }
    if (targetType === 'HEADQUARTER' && !targetHeadquarter.trim()) {
      setFormError('Please enter a target headquarter.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const created = await AdminAnnouncementService.createAnnouncement({
        id: draftIdRef.current,
        title: title.trim(),
        message: message.trim(),
        priority,
        target_type: targetType,
        target_employee_id: targetType === 'EMPLOYEE' ? targetEmployeeId : null,
        target_role: targetType === 'ROLE' ? targetRole : null,
        target_territory: targetType === 'TERRITORY' ? targetTerritory.trim() : null,
        target_headquarter: targetType === 'HEADQUARTER' ? targetHeadquarter.trim() : null,
        scheduled_at: scheduledIso,
        expires_at: expiresIso,
        is_active: isActive,
        created_by: currentUser.employeeCode || currentUser.id,
      });

      draftIdRef.current = generateUuidV4();
      setTitle('');
      setMessage('');
      setExpiresAtInput('');
      setFormSuccess(`Announcement "${created.title}" published to Supabase.`);
      await loadAnnouncements();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to publish announcement.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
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
          Sign in with your Supabase Admin/Manager PIN so announcements are written securely under your authenticated role (`fn_is_manager_or_admin()`).
        </p>
        <form onSubmit={handleAuthenticate} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1">Employee Code</label>
            <input
              type="text"
              value={authCode}
              onChange={(e) => setAuthCode(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg"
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
              className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg"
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Create Announcement Form */}
      <div className="lg:col-span-5 neu-card p-5 border border-[#DCE4EB]">
        <div className="flex items-center gap-2 mb-4">
          <Megaphone className="w-5 h-5 text-[#0F766E]" />
          <h3 className="text-base font-bold text-[#10243A]">Create Announcement</h3>
        </div>

        <form onSubmit={handleCreateAnnouncement} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Team Meeting Tomorrow"
              className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1">Message</label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tomorrow there will be a meeting at 7:00 PM at the office."
              className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as AnnouncementPriority)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
              >
                <option value="NORMAL">Normal</option>
                <option value="IMPORTANT">Important</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Target</label>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as AnnouncementTargetType)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
              >
                <option value="ALL">Everyone (ALL)</option>
                <option value="EMPLOYEE">Specific Employee</option>
                <option value="ROLE">Role</option>
                <option value="TERRITORY">Territory</option>
                <option value="HEADQUARTER">Headquarter</option>
              </select>
            </div>
          </div>

          {targetType === 'EMPLOYEE' && (
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Select Employee</label>
              <select
                value={targetEmployeeId}
                onChange={(e) => setTargetEmployeeId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.employeeCode || u.id})
                  </option>
                ))}
              </select>
            </div>
          )}

          {targetType === 'ROLE' && (
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Select Role</label>
              <select
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
              >
                <option value="MEDICAL_REP">MEDICAL_REP</option>
                <option value="REGIONAL_MANAGER">REGIONAL_MANAGER</option>
                <option value="HR_MANAGER">HR_MANAGER</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </div>
          )}

          {targetType === 'TERRITORY' && (
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Territory Keyword</label>
              <input
                type="text"
                value={targetTerritory}
                onChange={(e) => setTargetTerritory(e.target.value)}
                placeholder="e.g. Karimganj or Mizoram"
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
              />
            </div>
          )}

          {targetType === 'HEADQUARTER' && (
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Headquarter Keyword</label>
              <input
                type="text"
                value={targetHeadquarter}
                onChange={(e) => setTargetHeadquarter(e.target.value)}
                placeholder="e.g. Silchar HQ or Karimganj HQ"
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
              />
            </div>
          )}

          <div className="flex items-center gap-4 pt-1">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#334155]">
              <input
                type="checkbox"
                checked={sendNow}
                onChange={(e) => setSendNow(e.target.checked)}
              />
              Send Now
            </label>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#334155]">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              Active
            </label>
          </div>

          {!sendNow && (
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">Schedule Date & Time</label>
              <input
                type="datetime-local"
                value={scheduledAtInput}
                onChange={(e) => setScheduledAtInput(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1">Expiry (Optional)</label>
            <input
              type="datetime-local"
              value={expiresAtInput}
              onChange={(e) => setExpiresAtInput(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-lg bg-white"
            />
          </div>

          {formError && <p className="text-xs text-red-600 font-semibold">{formError}</p>}
          {formSuccess && <p className="text-xs text-emerald-700 font-semibold">{formSuccess}</p>}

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

      {/* Live Announcements List */}
      <div className="lg:col-span-7 neu-card p-5 border border-[#DCE4EB]">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-[#10243A]">Published Announcements</h3>
          <button
            onClick={loadAnnouncements}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {listError && <p className="text-xs text-red-600 mb-3">{listError}</p>}

        {loadingList ? (
          <p className="text-xs text-[#64748B]">Loading announcements...</p>
        ) : announcements.length === 0 ? (
          <p className="text-xs text-[#64748B]">No announcements created yet.</p>
        ) : (
          <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
            {announcements.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#0F172A]">{item.title}</span>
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
                      <span className="text-[10px] px-2 py-0.5 rounded bg-teal-50 text-[#0F766E] font-semibold">
                        {item.target_type}
                        {item.target_employee_id ? `: ${item.target_employee_id}` : ''}
                        {item.target_role ? `: ${item.target_role}` : ''}
                        {item.target_territory ? `: ${item.target_territory}` : ''}
                        {item.target_headquarter ? `: ${item.target_headquarter}` : ''}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] mt-1 whitespace-pre-wrap">{item.message}</p>
                    <p className="text-[11px] text-[#64748B] mt-1.5">
                      Scheduled: {new Date(item.scheduled_at).toLocaleString()}
                      {item.expires_at ? ` · Expires: ${new Date(item.expires_at).toLocaleString()}` : ''}
                      {` · ${item.is_active ? 'Active' : 'Inactive'}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={async () => {
                        setListError(null);
                        try {
                          await AdminAnnouncementService.toggleAnnouncementActive(item.id, !item.is_active);
                          await loadAnnouncements();
                        } catch (err: any) {
                          setListError(err?.message || 'Failed to update announcement status.');
                        }
                      }}
                      title={item.is_active ? 'Deactivate' : 'Activate'}
                      className="p-1.5 rounded-lg border border-[#E2E8F0] hover:bg-slate-50 cursor-pointer"
                    >
                      <Power className={`w-4 h-4 ${item.is_active ? 'text-emerald-600' : 'text-slate-400'}`} />
                    </button>
                    <button
                      onClick={async () => {
                        if (!window.confirm(`Delete announcement "${item.title}"? This action cannot be undone.`)) {
                          return;
                        }
                        setListError(null);
                        try {
                          await AdminAnnouncementService.deleteAnnouncement(item.id);
                          await loadAnnouncements();
                        } catch (err: any) {
                          setListError(err?.message || 'Failed to delete announcement.');
                        }
                      }}
                      title="Delete"
                      className="p-1.5 rounded-lg border border-[#E2E8F0] hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4 text-red-600" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
