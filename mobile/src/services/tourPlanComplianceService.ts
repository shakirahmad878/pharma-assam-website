import { AuthService } from './authService';
import { StorageService, STORAGE_KEYS } from './storageService';
import { SupabaseDbService } from './supabase/supabaseDbService';

export type TourPlanComplianceState =
  | 'COMPLIANT'
  | 'PENDING_APPROVAL'
  | 'REJECTED'
  | 'REMINDER'
  | 'WARNING'
  | 'FINAL_DEADLINE'
  | 'OVERDUE'
  | 'LOCKED'
  | 'UNVERIFIED';

export interface TourPlanComplianceResult {
  state: TourPlanComplianceState;
  isLocked: boolean;
  hasPlan: boolean;
  requiresAction: boolean;
  planStatus?: string;
  rejectionReason?: string | null;
  targetMonth: number;
  targetYear: number;
  targetLabel: string;
  serverDate?: string;
  source: 'SERVER' | 'CACHE' | 'UNVERIFIED';
  title: string;
  message: string;
  ctaLabel: string;
  employeeCode?: string;
}

type ComplianceListener = (result: TourPlanComplianceResult) => void;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const COMPLIANCE_CACHE_PREFIX = '@REPPULSE_TOUR_PLAN_COMPLIANCE_V1_';

const TOUR_PLAN_EXEMPT_ROLES = new Set([
  'DIRECTOR',
  'SUPER_ADMIN',
  'HR_MANAGER',
  'REGIONAL_MANAGER',
]);

export function isTourPlanExemptRole(role?: string | null): boolean {
  if (!role) return false;
  return TOUR_PLAN_EXEMPT_ROLES.has(role.trim().toUpperCase());
}

export function formatMonthYear(month: number, year: number): string {
  const name = MONTH_NAMES[Math.max(0, Math.min(11, month - 1))] || 'Month';
  return `${name} ${year}`;
}

export function getRequiredTourPlanTarget(date: Date): {
  day: number;
  currentMonth: number;
  currentYear: number;
  targetMonth: number;
  targetYear: number;
} {
  const day = date.getDate();
  const currentMonth = date.getMonth() + 1;
  const currentYear = date.getFullYear();

  if (day >= 22) {
    if (currentMonth === 12) {
      return { day, currentMonth, currentYear, targetMonth: 1, targetYear: currentYear + 1 };
    }
    return { day, currentMonth, currentYear, targetMonth: currentMonth + 1, targetYear: currentYear };
  }

  return { day, currentMonth, currentYear, targetMonth: currentMonth, targetYear: currentYear };
}

export function buildComplianceCopy(params: {
  state: TourPlanComplianceState;
  targetMonth: number;
  targetYear: number;
  rejectionReason?: string | null;
}): { title: string; message: string; ctaLabel: string } {
  const label = formatMonthYear(params.targetMonth, params.targetYear);

  switch (params.state) {
    case 'COMPLIANT':
      return {
        title: 'Tour Plan Approved',
        message: `Your ${label} Tour Plan has been approved.`,
        ctaLabel: 'View Tour Plan',
      };
    case 'PENDING_APPROVAL':
      return {
        title: 'Tour Plan Pending Approval',
        message: `Your ${label} Tour Plan has been submitted and is awaiting RSM approval.`,
        ctaLabel: 'View Tour Plan',
      };
    case 'REJECTED':
      return {
        title: 'Tour Plan Rejected',
        message: params.rejectionReason
          ? `Your ${label} Tour Plan was rejected by RSM: "${params.rejectionReason}". Please edit and resubmit.`
          : `Your ${label} Tour Plan was rejected by RSM. Please edit and resubmit.`,
        ctaLabel: 'Edit & Resubmit',
      };
    case 'REMINDER':
      return {
        title: 'Tour Plan Submission Required',
        message: `Your ${label} Tour Plan has not been submitted. Please submit it before the 25th.`,
        ctaLabel: 'Submit Tour Plan',
      };
    case 'WARNING':
      return {
        title: 'Tour Plan Deadline Approaching',
        message: `Your ${label} Tour Plan has not been submitted. Please submit it before the 25th.`,
        ctaLabel: 'Submit Tour Plan',
      };
    case 'FINAL_DEADLINE':
      return {
        title: 'Tour Plan Deadline Approaching',
        message: `FINAL DAY: Submit your ${label} Tour Plan today.`,
        ctaLabel: 'Submit Tour Plan',
      };
    case 'OVERDUE':
      return {
        title: 'Tour Plan Overdue',
        message: `Your ${label} Tour Plan was not submitted by the deadline.`,
        ctaLabel: 'Submit Tour Plan',
      };
    case 'LOCKED':
      return {
        title: 'Work Access Locked',
        message: `Your ${label} Tour Plan was not submitted by the required deadline. Submit Tour Plan to restore work access.`,
        ctaLabel: 'Submit Tour Plan',
      };
    case 'UNVERIFIED':
    default:
      return {
        title: 'Unable to verify Tour Plan status',
        message: 'Unable to verify Tour Plan status while offline. Connect to the internet to confirm compliance.',
        ctaLabel: 'Open Tour Plan',
      };
  }
}

/**
 * Pure compliance evaluator for unit tests and offline cache evaluation.
 * Authoritative runtime enforcement uses the Supabase server RPC when online.
 */
export function evaluateTourPlanCompliance(params: {
  date: Date;
  hasPlan: boolean;
  source: 'SERVER' | 'CACHE';
  employeeCode?: string;
  role?: string | null;
}): TourPlanComplianceResult {
  const { day, targetMonth, targetYear } = getRequiredTourPlanTarget(params.date);
  const targetLabel = formatMonthYear(targetMonth, targetYear);

  if (isTourPlanExemptRole(params.role)) {
    const copy = buildComplianceCopy({ state: 'COMPLIANT', targetMonth, targetYear });
    return {
      state: 'COMPLIANT',
      isLocked: false,
      hasPlan: true,
      requiresAction: false,
      targetMonth,
      targetYear,
      targetLabel,
      source: params.source,
      employeeCode: params.employeeCode,
      ...copy,
    };
  }

  let state: TourPlanComplianceState;
  let isLocked = false;

  if (params.hasPlan) {
    state = 'COMPLIANT';
    isLocked = false;
  } else if (day <= 21) {
    state = 'LOCKED';
    isLocked = true;
  } else if (day <= 23) {
    state = 'REMINDER';
  } else if (day === 24) {
    state = 'WARNING';
  } else if (day === 25) {
    state = 'FINAL_DEADLINE';
  } else {
    state = 'OVERDUE';
    isLocked = true;
  }

  const copy = buildComplianceCopy({ state, targetMonth, targetYear });

  return {
    state,
    isLocked,
    hasPlan: params.hasPlan,
    requiresAction: state !== 'COMPLIANT',
    targetMonth,
    targetYear,
    targetLabel,
    source: params.source,
    employeeCode: params.employeeCode,
    ...copy,
  };
}

export class TourPlanComplianceService {
  private static currentStatus: TourPlanComplianceResult | null = null;
  private static listeners: ComplianceListener[] = [];

  public static subscribe(listener: ComplianceListener): () => void {
    this.listeners.push(listener);
    if (this.currentStatus) {
      listener(this.currentStatus);
    }
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private static notify(result: TourPlanComplianceResult): void {
    this.currentStatus = result;
    this.listeners.forEach(l => {
      try {
        l(result);
      } catch {}
    });
  }

  public static getLatestStatus(): TourPlanComplianceResult | null {
    return this.currentStatus;
  }

  private static hasCachedPlanForMonth(
    planMap: Record<string, any> | null | undefined,
    month: number,
    year: number
  ): boolean {
    if (!planMap || typeof planMap !== 'object') return false;
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    return Object.keys(planMap).some(
      k => k.startsWith(prefix) && planMap[k]?.city && planMap[k]?.city !== 'No Plan Created'
    );
  }

  private static makeUnverified(
    targetMonth: number,
    targetYear: number,
    employeeCode?: string
  ): TourPlanComplianceResult {
    const copy = buildComplianceCopy({ state: 'UNVERIFIED', targetMonth, targetYear });
    return {
      state: 'UNVERIFIED',
      isLocked: false,
      hasPlan: false,
      requiresAction: false,
      targetMonth,
      targetYear,
      targetLabel: formatMonthYear(targetMonth, targetYear),
      source: 'UNVERIFIED',
      employeeCode,
      ...copy,
    };
  }

  /**
   * Authoritative compliance check:
   * - Online: calls Supabase RPC `check_my_tour_plan_compliance()` (server IST date + auth.uid() employee isolation).
   * - Offline / network error: checks cached Tour Plan; NEVER falsely locks if status cannot be confirmed.
   */
  public static async checkCompliance(): Promise<TourPlanComplianceResult> {
    const user = AuthService.getCurrentUser();
    const empCode = (user?.employeeCode || '').trim().toUpperCase();
    const localTarget = getRequiredTourPlanTarget(new Date());

    if (!empCode) {
      const unverified = this.makeUnverified(localTarget.targetMonth, localTarget.targetYear);
      this.notify(unverified);
      return unverified;
    }

    const cacheKey = `${COMPLIANCE_CACHE_PREFIX}${empCode.toLowerCase()}`;

    if (isTourPlanExemptRole(user?.role)) {
      const exemptResult = evaluateTourPlanCompliance({
        date: new Date(),
        hasPlan: true,
        source: 'CACHE',
        employeeCode: empCode,
        role: user?.role,
      });
      await StorageService.setItem(cacheKey, exemptResult);
      this.notify(exemptResult);
      return exemptResult;
    }

    const tourPlansKey = `${STORAGE_KEYS.TOUR_PLANS_CACHE}_${empCode.toLowerCase()}`;

    const rpcRes = await SupabaseDbService.checkMyTourPlanCompliance();

    if (rpcRes.ok && rpcRes.data && rpcRes.data.authenticated) {
      const d = rpcRes.data;
      const rawState = (d.state || 'UNVERIFIED') as TourPlanComplianceState;
      const targetMonth = d.target_month || localTarget.targetMonth;
      const targetYear = d.target_year || localTarget.targetYear;
      const hasPlan = Boolean(d.has_plan);
      const isLocked = Boolean(d.is_locked);
      const planStatus = d.plan_status;
      const rejectionReason = d.rejection_reason || null;
      const copy = buildComplianceCopy({ state: rawState, targetMonth, targetYear, rejectionReason });

      const result: TourPlanComplianceResult = {
        state: rawState,
        isLocked,
        hasPlan,
        requiresAction: rawState !== 'COMPLIANT' && rawState !== 'UNVERIFIED',
        planStatus,
        rejectionReason,
        targetMonth,
        targetYear,
        targetLabel: formatMonthYear(targetMonth, targetYear),
        serverDate: d.server_date,
        source: 'SERVER',
        employeeCode: d.employee_code || empCode,
        ...copy,
      };

      await StorageService.setItem(cacheKey, result);
      this.notify(result);
      return result;
    }

    // Offline / network error path: check cached plan status without falsely locking unverified users.
    const cachedPlans = await StorageService.getItem<Record<string, any>>(tourPlansKey, {});
    if (this.hasCachedPlanForMonth(cachedPlans, localTarget.targetMonth, localTarget.targetYear)) {
      const prefix = `${localTarget.targetYear}-${String(localTarget.targetMonth).padStart(2, '0')}`;
      const monthEntries = Object.keys(cachedPlans)
        .filter((k) => k.startsWith(prefix) && cachedPlans[k]?.city && cachedPlans[k]?.city !== 'No Plan Created')
        .map((k) => cachedPlans[k]);
      const isApproved = monthEntries.some((p) => ['APPROVED', 'COMPLETED', 'DEVIATED'].includes(p?.status));
      if (isApproved) {
        const compliantFromCache = evaluateTourPlanCompliance({
          date: new Date(),
          hasPlan: true,
          source: 'CACHE',
          employeeCode: empCode,
        });
        this.notify(compliantFromCache);
        return compliantFromCache;
      }
    }

    const unverified = this.makeUnverified(localTarget.targetMonth, localTarget.targetYear, empCode);
    this.notify(unverified);
    return unverified;
  }
}
