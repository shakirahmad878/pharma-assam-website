import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  SafeAreaView,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AuthService } from '../../services/authService';
import { RouteService } from '../../services/routeService';
import { SyncService, SyncStats } from '../../services/sync/syncService';
import { AttendanceService } from '../../services/attendanceService';
import { SupabaseDbService } from '../../services/supabase/supabaseDbService';
import { DivisionService } from '../../services/divisionService';
import { TourPlanComplianceService, TourPlanComplianceResult } from '../../services/tourPlanComplianceService';
import { NotificationService } from '../../services/notificationService';
import { FeatureSection, FeatureTileItem } from '../../components/dashboard/FeatureSection';
import { UserProfile } from '../../types';

const appConfig = require('../../../app.json');
const APP_VERSION: string = appConfig?.expo?.version || '1.7.12';

interface DashboardScreenProps {
  onNavigate: (screen: string, params?: any) => void;
  onOpenDrawer: () => void;
}

const getTimeGreeting = (): string => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning,';
  if (hour < 17) return 'Good afternoon,';
  return 'Good evening,';
};

const formatSyncTime = (iso: string | null): string => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    }).toLowerCase();
  } catch {
    return '';
  }
};

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  onNavigate,
  onOpenDrawer,
}) => {
  const [user, setUser] = useState<UserProfile | null>(AuthService.getCurrentUser());
  const [isWorking, setIsWorking] = useState(false);
  const [punchInTime, setPunchInTime] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);
  const [syncStats, setSyncStats] = useState<SyncStats>({
    pending: 0,
    syncing: 0,
    synced: 0,
    failed: 0,
    total: 0,
    lastSyncTime: null,
  });
  const [tourCompliance, setTourCompliance] = useState<TourPlanComplianceResult | null>(
    TourPlanComplianceService.getLatestStatus()
  );
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(
    NotificationService.getCachedUnreadCount()
  );

  const loadDashboardData = async () => {
    const usr = AuthService.getCurrentUser();
    setUser(usr);

    await RouteService.getActiveRoute();
    await RouteService.getTodayMTPDay();

    const att = await AttendanceService.getTodayAttendance();
    setIsWorking(att.isPunchedIn);
    setPunchInTime(att.punchInTime || null);

    try {
      const stats = await SyncService.getStats();
      setSyncStats(stats);
    } catch {}

    try {
      const compliance = await TourPlanComplianceService.checkCompliance();
      setTourCompliance(compliance);
    } catch {}

    try {
      const unread = await NotificationService.fetchUnreadCount();
      setUnreadNotificationsCount(unread);
    } catch {}

    if (usr?.role === 'REGIONAL_MANAGER' || usr?.role === 'SUPER_ADMIN' || usr?.role === 'AREA_MANAGER') {
      try {
        const pending = await SupabaseDbService.getPendingLateLoginRequests();
        setPendingApprovalsCount(pending.length);
      } catch {}
    }
  };

  useEffect(() => {
    const unsubCompliance = TourPlanComplianceService.subscribe(setTourCompliance);
    const unsubSync = SyncService.subscribe(setSyncStats);
    const unsubNotifs = NotificationService.subscribe((_items, unread) => {
      setUnreadNotificationsCount(unread);
    });
    NotificationService.subscribeToRealtime();
    loadDashboardData();
    return () => {
      unsubCompliance();
      unsubSync();
      unsubNotifs();
      NotificationService.unsubscribeFromRealtime();
    };
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadDashboardData();
    setRefreshing(false);
  };

  const verifyNotLockedBeforeWork = async (): Promise<boolean> => {
    const latest = await TourPlanComplianceService.checkCompliance();
    setTourCompliance(latest);
    if (latest.isLocked) {
      Alert.alert(
        'Work Access Locked 🔒',
        latest.message,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Submit Tour Plan', onPress: () => onNavigate('TOUR_PLAN') },
        ]
      );
      return false;
    }
    return true;
  };

  const handleTilePress = async (screen: string) => {
    const fieldWorkScreens = ['DOCTORS', 'FIRMS', 'VISITS', 'ORDERS', 'ATTENDANCE', 'VISIT_EXECUTION_LIST'];
    if (fieldWorkScreens.includes(screen) && tourCompliance?.isLocked) {
      const ok = await verifyNotLockedBeforeWork();
      if (!ok) return;
    }

    if (user?.role === 'MEDICAL_REP' && !isWorking) {
      Alert.alert(
        'Duty Shift Required ⚠️',
        'Please tap "Start Working" first to capture your selfie and select your designated route before conducting field visits.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Start Working Now',
            onPress: async () => {
              const ok = await verifyNotLockedBeforeWork();
              if (ok) onNavigate('ATTENDANCE');
            },
          },
        ]
      );
      return;
    }
    onNavigate(screen);
  };

  const handleDutyPress = async () => {
    if (isWorking) {
      Alert.alert(
        'Stop Working',
        'Mark shift punch-out and conclude field operations for today?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Stop Working',
            style: 'destructive',
            onPress: async () => {
              await AttendanceService.punchOut();
              setIsWorking(false);
              setPunchInTime(null);
            },
          },
        ]
      );
    } else {
      const ok = await verifyNotLockedBeforeWork();
      if (ok) {
        onNavigate('ATTENDANCE');
      }
    }
  };

  const displayName = (user?.name || user?.employeeCode || 'Team Member').trim();
  const avatarInitial = displayName.charAt(0).toUpperCase() || 'R';
  const hqLabel = (user?.headquarter || 'Silchar').trim();
  const userDiv = DivisionService.getUserDivision(user);
  const divisionFooter = userDiv === 'ALL' ? 'Barak Division' : DivisionService.getDivisionLabel(userDiv);

  // Real Field Duty + Sync status line
  const lastSyncFormatted = formatSyncTime(syncStats.lastSyncTime);
  const syncStatusText =
    syncStats.syncing > 0
      ? 'Syncing data...'
      : syncStats.failed > 0
      ? `${syncStats.failed} sync error${syncStats.failed === 1 ? '' : 's'}`
      : syncStats.pending > 0
      ? `${syncStats.pending} pending sync`
      : lastSyncFormatted
      ? `All data synced ${lastSyncFormatted}`
      : 'All data synced';

  const statusDotColor =
    syncStats.failed > 0 || tourCompliance?.isLocked
      ? '#EF4444'
      : syncStats.syncing > 0 || syncStats.pending > 0
      ? '#F59E0B'
      : isWorking
      ? '#16A34A'
      : '#94A3B8';

  const fieldWorkItems: FeatureTileItem[] = [
    {
      key: 'visits',
      label: 'Visits',
      iconName: 'location-outline',
      onPress: () => handleTilePress('VISIT_EXECUTION_LIST'),
    },
    {
      key: 'doctors',
      label: 'Doctors',
      iconName: 'people-outline',
      onPress: () => handleTilePress('DOCTORS'),
    },
    {
      key: 'firms',
      label: 'Firms',
      iconName: 'cube-outline',
      onPress: () => handleTilePress('FIRMS'),
    },
    {
      key: 'calendar',
      label: 'Calendar',
      iconName: 'calendar-outline',
      showBadge: Boolean(tourCompliance?.requiresAction),
      onPress: () => onNavigate('TOUR_PLAN'),
    },
  ];

  const moneyItems: FeatureTileItem[] = [
    {
      key: 'expenses',
      label: 'Expenses',
      customIcon: <Text style={styles.rupeeOutline}>₹</Text>,
      onPress: () => onNavigate('EXPENSES'),
    },
    {
      key: 'business',
      label: 'Business',
      iconName: 'trending-up-outline',
      onPress: () => onNavigate('BUSINESS_PLAN'),
    },
    {
      key: 'orders',
      label: 'Orders',
      iconName: 'cart-outline',
      onPress: () => onNavigate('ORDERS'),
    },
    {
      key: 'reports',
      label: 'Reports',
      iconName: 'bar-chart-outline',
      onPress: () => onNavigate('REPORTS'),
    },
  ];

  const peopleAndTimeItems: FeatureTileItem[] = [
    {
      key: 'leaves',
      label: 'Leaves',
      iconName: 'airplane-outline',
      onPress: () => onNavigate('LEAVES'),
    },
    {
      key: 'holidays',
      label: 'Holidays',
      iconName: 'sunny-outline',
      onPress: () => onNavigate('HOLIDAYS'),
    },
    {
      key: 'birthdays',
      label: 'Birthdays',
      iconName: 'gift-outline',
      onPress: () => {
        Alert.alert(
          'Celebrations & Greetings',
          'No doctor birthdays or clinic anniversaries scheduled for today in Barak Division.'
        );
      },
    },
    {
      key: 'team',
      label: 'Team',
      iconName: 'person-outline',
      showBadge: pendingApprovalsCount > 0,
      onPress: () => onNavigate('TEAM_MANAGEMENT'),
    },
  ];

  const toolsItems: FeatureTileItem[] = [
    {
      key: 'files',
      label: 'Files',
      iconName: 'document-text-outline',
      onPress: () => onNavigate('FILES'),
    },
    {
      key: 'monthly-summary',
      label: 'Monthly Summary',
      iconName: 'pie-chart-outline',
      onPress: () => onNavigate('MONTHLY_SUMMARY'),
    },
    {
      key: 'notifications',
      label: 'Notifications',
      iconName: 'notifications-outline',
      badgeCount: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
      onPress: () => onNavigate('NOTIFICATIONS'),
    },
    {
      key: 'sync-center',
      label: 'Sync Center',
      iconName: 'cloud-upload-outline',
      showBadge: syncStats.pending > 0 || syncStats.failed > 0,
      onPress: () => onNavigate('SYNC_CENTER'),
    },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#0F766E" />
        }
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <View style={styles.headerTextCol}>
            <Text style={styles.greetingText}>{getTimeGreeting()}</Text>
            <Text style={styles.employeeNameText} numberOfLines={1}>
              {displayName}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.avatarCircle}
            onPress={onOpenDrawer}
            activeOpacity={0.8}
          >
            <Text style={styles.avatarInitial}>{avatarInitial}</Text>
          </TouchableOpacity>
        </View>

        {/* Field Duty + Sync Status */}
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: statusDotColor }]} />
          <Text style={styles.statusText} numberOfLines={1}>
            {isWorking ? 'Field Duty Active' : 'Field Duty Inactive'} · {syncStatusText}
          </Text>
        </View>

        {/* Start Working / Field Duty Card */}
        <TouchableOpacity
          style={[
            styles.dutyCard,
            tourCompliance?.isLocked && !isWorking ? styles.dutyCardLocked : null,
          ]}
          onPress={handleDutyPress}
          activeOpacity={0.85}
        >
          <View style={styles.dutyCardTextCol}>
            <Text style={styles.dutyCardTitle}>
              {isWorking
                ? 'Stop Working'
                : tourCompliance?.isLocked
                ? 'Work Access Locked'
                : 'Start Working'}
            </Text>
            <Text style={styles.dutyCardSubtitle} numberOfLines={1}>
              {isWorking
                ? `Since ${punchInTime || '--:--'} · HQ: ${hqLabel}`
                : tourCompliance?.isLocked
                ? `Submit Tour Plan to unlock · HQ: ${hqLabel}`
                : `Tap to start shift · HQ: ${hqLabel}`}
            </Text>
          </View>
          <View style={styles.dutyPlayCircle}>
            <Ionicons
              name={
                isWorking
                  ? 'stop'
                  : tourCompliance?.isLocked
                  ? 'lock-closed'
                  : 'play'
              }
              size={16}
              color="#FFFFFF"
            />
          </View>
        </TouchableOpacity>

        {/* Tour Plan Compliance Banner (only shown when non-compliant or unverified) */}
        {tourCompliance && tourCompliance.state !== 'COMPLIANT' ? (
          <View
            style={[
              styles.complianceBanner,
              tourCompliance.isLocked ||
              tourCompliance.state === 'OVERDUE' ||
              tourCompliance.state === 'FINAL_DEADLINE'
                ? styles.complianceBannerDanger
                : styles.complianceBannerWarn,
            ]}
          >
            <View style={styles.complianceHeader}>
              <Ionicons
                name={tourCompliance.isLocked ? 'lock-closed' : 'calendar-outline'}
                size={18}
                color={
                  tourCompliance.isLocked ||
                  tourCompliance.state === 'OVERDUE' ||
                  tourCompliance.state === 'FINAL_DEADLINE'
                    ? '#DC2626'
                    : '#B45309'
                }
              />
              <Text
                style={[
                  styles.complianceTitle,
                  {
                    color:
                      tourCompliance.isLocked ||
                      tourCompliance.state === 'OVERDUE' ||
                      tourCompliance.state === 'FINAL_DEADLINE'
                        ? '#991B1B'
                        : '#92400E',
                  },
                ]}
              >
                {tourCompliance.title}
              </Text>
            </View>
            <Text
              style={[
                styles.complianceMessage,
                {
                  color:
                    tourCompliance.isLocked ||
                    tourCompliance.state === 'OVERDUE' ||
                    tourCompliance.state === 'FINAL_DEADLINE'
                      ? '#7F1D1D'
                      : '#78350F',
                },
              ]}
            >
              {tourCompliance.message}
            </Text>
            <TouchableOpacity
              onPress={() => onNavigate('TOUR_PLAN')}
              activeOpacity={0.85}
              style={[
                styles.complianceBtn,
                {
                  backgroundColor:
                    tourCompliance.isLocked ||
                    tourCompliance.state === 'OVERDUE' ||
                    tourCompliance.state === 'FINAL_DEADLINE'
                      ? '#DC2626'
                      : '#0F766E',
                },
              ]}
            >
              <Text style={styles.complianceBtnText}>{tourCompliance.ctaLabel}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Feature Sections */}
        <FeatureSection title="Field work" items={fieldWorkItems} />
        <FeatureSection title="Money" items={moneyItems} />
        <FeatureSection title="People and time" items={peopleAndTimeItems} />
        <FeatureSection title="Tools" items={toolsItems} />

        {/* Footer */}
        <Text style={styles.footerText}>
          RepPulse v{APP_VERSION} ({divisionFooter})
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTextCol: {
    flex: 1,
    paddingRight: 12,
  },
  greetingText: {
    fontSize: 14,
    color: '#475569',
  },
  employeeNameText: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: '#0F172A',
    marginTop: 1,
  },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0F766E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '700',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 12.5,
    color: '#475569',
    flex: 1,
  },
  dutyCard: {
    width: '100%',
    minHeight: 68,
    borderRadius: 20,
    backgroundColor: '#0F766E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    marginBottom: 4,
  },
  dutyCardLocked: {
    backgroundColor: '#991B1B',
  },
  dutyCardTextCol: {
    flex: 1,
    paddingRight: 12,
    gap: 2,
  },
  dutyCardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  dutyCardSubtitle: {
    fontSize: 12.5,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.85)',
  },
  dutyPlayCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  complianceBanner: {
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  complianceBannerWarn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  complianceBannerDanger: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  complianceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  complianceTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  complianceMessage: {
    fontSize: 12,
    marginTop: 4,
    lineHeight: 17,
  },
  complianceBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  complianceBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  rupeeOutline: {
    fontSize: 21,
    fontWeight: '500',
    color: '#0F766E',
    lineHeight: 24,
  },
  footerText: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: 11,
    color: '#64748B',
  },
});
