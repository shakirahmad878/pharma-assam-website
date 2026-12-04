import { User, UserRole, UserPermissions } from '../types';
import { INITIAL_USERS } from '../data/mockData';
import { SUPABASE_CONFIG } from '../config/supabase';
import { AdminAnnouncementService } from './adminAnnouncementService';

const CURRENT_USER_KEY = 'pharma_sfa_current_user';

export class AuthService {
  static normalizeUser(user: User): User {
    const isShakir =
      user.username?.toLowerCase() === 'shakir878' ||
      user.employeeCode?.toUpperCase() === 'NLCL-0002' ||
      user.id === 'usr-nlcl-0002';
    if (isShakir && user.role !== 'SUPER_ADMIN') {
      return { ...user, role: 'SUPER_ADMIN' };
    }
    return user;
  }

  static getCurrentUser(): User | null {
    const stored = localStorage.getItem(CURRENT_USER_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as User;
        const normalized = this.normalizeUser(parsed);
        if (normalized.role !== parsed.role) {
          localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(normalized));
        }
        return normalized;
      } catch (e) {
        console.error('Failed to parse stored user', e);
      }
    }
    return null;
  }

  static setCurrentUser(user: User | null): void {
    if (user) {
      const normalized = this.normalizeUser(user);
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(normalized));
    } else {
      localStorage.removeItem(CURRENT_USER_KEY);
    }
  }

  private static resolveEmployeeCode(identifier: string, usersList: User[]): string | null {
    const clean = identifier.trim();
    const lower = clean.toLowerCase();
    if (/^nlcl-\d+$/i.test(clean)) {
      return clean.toUpperCase();
    }
    if (/^\d{4}$/.test(clean)) {
      return `NLCL-${clean}`;
    }
    const pool = usersList && usersList.length > 0 ? usersList : INITIAL_USERS;
    const found =
      pool.find(
        (u) =>
          (u.username && u.username.toLowerCase() === lower) ||
          (u.employeeCode && u.employeeCode.toLowerCase() === lower) ||
          (u.email && u.email.toLowerCase() === lower) ||
          (u.id && u.id.toLowerCase() === lower)
      ) ||
      INITIAL_USERS.find(
        (u) =>
          (u.username && u.username.toLowerCase() === lower) ||
          (u.employeeCode && u.employeeCode.toLowerCase() === lower) ||
          (u.email && u.email.toLowerCase() === lower)
      );
    return found?.employeeCode ? found.employeeCode.toUpperCase() : null;
  }

  static async loginWithServer(
    identifier: string,
    pinAttempt: string,
    usersList: User[] = INITIAL_USERS
  ): Promise<{ success: boolean; user?: User; error?: string }> {
    const genericError = 'Invalid credentials. Please check your Username/Employee Code and PIN.';
    const cleanPin = pinAttempt.trim();
    if (!identifier.trim() || !cleanPin) {
      return { success: false, error: genericError };
    }

    // Always invalidate any previous Supabase/app session before authenticating
    AdminAnnouncementService.clearSession();
    localStorage.removeItem(CURRENT_USER_KEY);

    const employeeCode = this.resolveEmployeeCode(identifier, usersList);
    if (!employeeCode) {
      return { success: false, error: genericError };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/functions/v1/nlcl-auth-login`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_CONFIG.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'login',
          employeeCode,
          pin: cleanPin,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.access_token) {
        return { success: false, error: genericError };
      }

      AdminAnnouncementService.setSession(data.access_token, data.expires_at);

      const pool = usersList && usersList.length > 0 ? usersList : INITIAL_USERS;
      const matchedLocal =
        pool.find((u) => u.employeeCode?.toUpperCase() === employeeCode) ||
        INITIAL_USERS.find((u) => u.employeeCode?.toUpperCase() === employeeCode);

      const serverUser = data.user || {};
      const resolvedRole = (serverUser.role || matchedLocal?.role || 'MEDICAL_REP') as UserRole;
      const assembledUser: User = this.normalizeUser({
        id: serverUser.id || matchedLocal?.id || `usr-${employeeCode.toLowerCase()}`,
        name: serverUser.name || matchedLocal?.name || employeeCode,
        username: matchedLocal?.username || employeeCode.toLowerCase(),
        email: serverUser.email || matchedLocal?.email || '',
        phone: serverUser.phone || matchedLocal?.phone || '',
        role: resolvedRole,
        companyId: matchedLocal?.companyId || 'comp-01',
        companyName: matchedLocal?.companyName || 'New Life Care Laboratories Pvt. Ltd.',
        territoryId: matchedLocal?.territoryId || 'terr-01',
        territoryName: serverUser.territory || matchedLocal?.territoryName || 'Barak Valley',
        employeeCode,
        isActive: serverUser.is_active !== false,
        permissions: matchedLocal?.permissions,
      });

      if (assembledUser.isActive === false) {
        AdminAnnouncementService.clearSession();
        return { success: false, error: 'This account is inactive. Please contact an administrator.' };
      }

      this.setCurrentUser(assembledUser);
      return { success: true, user: assembledUser };
    } catch {
      clearTimeout(timeoutId);
      return { success: false, error: 'Unable to reach authentication server. Please try again.' };
    }
  }

  static changePassword(
    userId: string,
    oldPasswordAttempt: string,
    newPassword: string,
    usersList: User[]
  ): { success: boolean; error?: string; updatedUser?: User } {
    const user = usersList.find(u => u.id === userId);
    if (!user) {
      return { success: false, error: 'User not found.' };
    }

    const currentPass = user.password || (user.role === 'SUPER_ADMIN' ? '1280' : '1234');
    if (oldPasswordAttempt.trim() !== currentPass) {
      return { success: false, error: 'Current password does not match.' };
    }

    if (!newPassword || newPassword.trim().length < 4) {
      return { success: false, error: 'New password must be at least 4 characters long.' };
    }

    const updatedUser: User = {
      ...user,
      password: newPassword.trim(),
    };

    const currentActive = this.getCurrentUser();
    if (currentActive && currentActive.id === userId) {
      this.setCurrentUser(updatedUser);
    }

    return { success: true, updatedUser };
  }

  static resetPasswordByAdmin(
    targetUserId: string,
    newPassword: string,
    usersList: User[]
  ): { success: boolean; error?: string; updatedUser?: User } {
    const user = usersList.find(u => u.id === targetUserId);
    if (!user) {
      return { success: false, error: 'User not found.' };
    }

    if (!newPassword || newPassword.trim().length < 4) {
      return { success: false, error: 'Password must be at least 4 characters long.' };
    }

    const updatedUser: User = {
      ...user,
      password: newPassword.trim(),
    };

    return { success: true, updatedUser };
  }

  static logout(): void {
    AdminAnnouncementService.clearSession();
    localStorage.removeItem(CURRENT_USER_KEY);
  }

  static switchUser(user: User): User {
    AdminAnnouncementService.clearSession();
    const normalized = this.normalizeUser(user);
    this.setCurrentUser(normalized);
    return normalized;
  }

  static canAccessTab(tab: string, user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return false;
    const role = this.normalizeUser(u).role;
    if (role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'DIRECTOR') {
      return true;
    }
    if (role === 'REGIONAL_MANAGER' || role === 'AREA_MANAGER' || role === 'MANAGER' || role === 'HR_MANAGER') {
      return tab !== 'admin_portal' && tab !== 'staff';
    }
    // MEDICAL_REP: strictly field-level routes only
    const mrAllowed = new Set([
      'dashboard',
      'dcr',
      'tour_plans',
      'orders',
      'rcpa',
      'doctors',
      'chemists',
      'products',
      'territories',
    ]);
    return mrAllowed.has(tab);
  }

  static isSuperAdmin(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return false;
    return Boolean(u.role === 'SUPER_ADMIN' || u.role === 'DIRECTOR' || u.username?.toLowerCase() === 'shakir878' || u.employeeCode === 'NLCL-0002' || (u.name && u.name.toLowerCase().includes('shakir')));
  }

  static isAdmin(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    return !!u && u.role === 'ADMIN';
  }

  static isManager(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    return !!u && (u.role === 'MANAGER' || u.role === 'AREA_MANAGER' || u.role === 'REGIONAL_MANAGER');
  }

  static isMedicalRep(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    return !!u && u.role === 'MEDICAL_REP';
  }

  static canAccessAdminPortal(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return false;
    return u.role === 'SUPER_ADMIN' || u.role === 'ADMIN' || u.role === 'MANAGER' || u.role === 'AREA_MANAGER' || u.role === 'REGIONAL_MANAGER';
  }

  static canManageCompanies(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    return !!u && u.role === 'SUPER_ADMIN';
  }

  static canManageUsers(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return false;
    if (u.role === 'SUPER_ADMIN' || u.role === 'ADMIN') return true;
    return !!u.permissions?.canManageUsers;
  }

  static canModifyDatabase(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return false;
    if (u.role === 'SUPER_ADMIN' || u.role === 'ADMIN') return true;
    return !!u.permissions?.canModifyDatabase;
  }

  static canAccessTelemetry(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return false;
    return (
      u.role === 'SUPER_ADMIN' || 
      u.role === 'ADMIN' || 
      u.role === 'DIRECTOR' || 
      u.role === 'REGIONAL_MANAGER' || 
      u.role === 'HR_MANAGER' || 
      u.username?.toLowerCase() === 'shakir878' ||
      u.employeeCode === 'NLCL-0002' ||
      u.employeeCode === 'NLCL-0001'
    );
  }

  static canManageMasterData(user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return false;
    return u.role === 'SUPER_ADMIN' || u.role === 'ADMIN' || u.role === 'MANAGER' || u.role === 'AREA_MANAGER' || u.role === 'REGIONAL_MANAGER';
  }

  static hasPermission(key: keyof UserPermissions, user?: User | null): boolean {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return false;
    if (u.role === 'SUPER_ADMIN') return true;
    if (u.role === 'ADMIN') {
      if (key === 'canManageUsers' || key === 'canManageDoctors' || key === 'canManageChemists' || 
          key === 'canManageProducts' || key === 'canManageTerritories' || key === 'canApproveDCR' || 
          key === 'canApproveTourPlans' || key === 'canApproveExpenses' || key === 'canExportData' || 
          key === 'canModifyDatabase' || key === 'canViewAuditLogs') {
        return true;
      }
    }
    return !!u.permissions?.[key];
  }

  static getCompanyScopedData<T extends { companyId?: string }>(items: T[], user?: User | null, selectedCompanyFilter?: string): T[] {
    const u = user !== undefined ? user : this.getCurrentUser();
    if (!u) return items;
    
    // Super Admin: Can view all, or filter by specific company if selected
    if (u.role === 'SUPER_ADMIN') {
      if (!selectedCompanyFilter || selectedCompanyFilter === 'ALL') {
        return items;
      }
      return items.filter(item => !item.companyId || item.companyId === selectedCompanyFilter);
    }

    // Company Admin: Strictly restricted to their own company's data
    if (u.role === 'ADMIN') {
      const targetCompany = u.companyId || 'comp-01';
      return items.filter(item => !item.companyId || item.companyId === targetCompany);
    }

    // Manager: Restricted to their company
    if (this.isManager(u)) {
      const targetCompany = u.companyId || 'comp-01';
      return items.filter(item => !item.companyId || item.companyId === targetCompany);
    }

    // Rep: Scoped to their company
    const targetCompany = u.companyId || 'comp-01';
    return items.filter(item => !item.companyId || item.companyId === targetCompany);
  }
}

