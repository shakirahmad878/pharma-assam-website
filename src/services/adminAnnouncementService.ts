import { SUPABASE_CONFIG } from '../config/supabase';

export type AnnouncementPriority = 'NORMAL' | 'IMPORTANT' | 'URGENT';
export type AnnouncementTargetType = 'ALL' | 'EMPLOYEE' | 'ROLE' | 'TERRITORY' | 'HEADQUARTER';

export interface AdminAnnouncement {
  id: string;
  title: string;
  message: string;
  notification_type: string;
  priority: AnnouncementPriority;
  created_by: string;
  created_at: string;
  scheduled_at: string;
  expires_at: string | null;
  is_active: boolean;
  target_type: AnnouncementTargetType;
  target_employee_id: string | null;
  target_role: string | null;
  target_territory: string | null;
  target_headquarter: string | null;
}

export interface CreateAnnouncementInput {
  id: string;
  title: string;
  message: string;
  priority: AnnouncementPriority;
  target_type: AnnouncementTargetType;
  target_employee_id?: string | null;
  target_role?: string | null;
  target_territory?: string | null;
  target_headquarter?: string | null;
  scheduled_at: string;
  expires_at?: string | null;
  is_active: boolean;
  created_by: string;
}

const ADMIN_TOKEN_KEY = 'reppulse_admin_supabase_token';
const ADMIN_TOKEN_EXP_KEY = 'reppulse_admin_supabase_token_exp';

export class AdminAnnouncementService {
  static getAccessToken(): string | null {
    try {
      const token = localStorage.getItem(ADMIN_TOKEN_KEY);
      const exp = Number(localStorage.getItem(ADMIN_TOKEN_EXP_KEY) || '0');
      if (!token) return null;
      if (exp && Date.now() >= exp * 1000 - 30000) {
        return null;
      }
      return token;
    } catch {
      return null;
    }
  }

  static setSession(accessToken: string, expiresAt?: number | string | null): void {
    try {
      localStorage.setItem(ADMIN_TOKEN_KEY, accessToken);
      if (expiresAt !== undefined && expiresAt !== null) {
        localStorage.setItem(ADMIN_TOKEN_EXP_KEY, String(expiresAt));
      } else {
        localStorage.removeItem(ADMIN_TOKEN_EXP_KEY);
      }
    } catch {}
  }

  static clearSession(): void {
    try {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      localStorage.removeItem(ADMIN_TOKEN_EXP_KEY);
    } catch {}
  }

  static async authenticateWithPin(
    employeeCode: string,
    pin: string
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/functions/v1/nlcl-auth-login`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_CONFIG.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'login',
          employeeCode: employeeCode.trim().toUpperCase(),
          pin: pin.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.access_token) {
        return { ok: false, error: data?.error || `Authentication failed (HTTP ${res.status})` };
      }
      localStorage.setItem(ADMIN_TOKEN_KEY, data.access_token);
      if (data.expires_at) {
        localStorage.setItem(ADMIN_TOKEN_EXP_KEY, String(data.expires_at));
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Network error authenticating admin session.' };
    }
  }

  private static getAuthHeaders(): Record<string, string> {
    const token = this.getAccessToken();
    if (!token) {
      throw new Error('Admin Supabase session required. Please sign in with your PIN.');
    }
    return {
      apikey: SUPABASE_CONFIG.apiKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  private static sanitizeError(status: number, fallback: string): Error {
    if (status === 401 || status === 403) {
      return new Error('Admin session expired or unauthorized. Please sign in again.');
    }
    return new Error(fallback);
  }

  static async fetchAnnouncements(): Promise<AdminAnnouncement[]> {
    const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/notifications?order=created_at.desc`, {
      method: 'GET',
      headers: this.getAuthHeaders(),
    });
    if (!res.ok) {
      if (res.status === 401) this.clearSession();
      throw this.sanitizeError(res.status, 'Unable to load announcements. Please try again.');
    }
    return await res.json();
  }

  static async createAnnouncement(input: CreateAnnouncementInput): Promise<AdminAnnouncement> {
    const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/notifications`, {
      method: 'POST',
      headers: {
        ...this.getAuthHeaders(),
        Prefer: 'return=representation,resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: input.id,
        title: input.title.trim(),
        message: input.message.trim(),
        notification_type: 'ANNOUNCEMENT',
        priority: input.priority,
        created_by: input.created_by,
        scheduled_at: input.scheduled_at,
        expires_at: input.expires_at || null,
        is_active: input.is_active,
        target_type: input.target_type,
        target_employee_id: input.target_type === 'EMPLOYEE' ? (input.target_employee_id || null) : null,
        target_role: input.target_type === 'ROLE' ? (input.target_role || null) : null,
        target_territory: input.target_type === 'TERRITORY' ? (input.target_territory || null) : null,
        target_headquarter: input.target_type === 'HEADQUARTER' ? (input.target_headquarter || null) : null,
      }),
    });
    if (!res.ok) {
      if (res.status === 401) this.clearSession();
      throw this.sanitizeError(
        res.status,
        'Unable to publish announcement. Please check the target and try again.'
      );
    }
    const rows = await res.json();
    return Array.isArray(rows) ? rows[0] : rows;
  }

  static async toggleAnnouncementActive(id: string, isActive: boolean): Promise<void> {
    const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/notifications?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ is_active: isActive }),
    });
    if (!res.ok) {
      if (res.status === 401) this.clearSession();
      throw this.sanitizeError(res.status, 'Unable to update announcement status. Please try again.');
    }
  }

  static async deleteAnnouncement(id: string): Promise<void> {
    const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/notifications?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders(),
    });
    if (!res.ok) {
      if (res.status === 401) this.clearSession();
      throw this.sanitizeError(res.status, 'Unable to delete announcement. Please try again.');
    }
  }
}
