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
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, radius, shadows } from '../../constants/theme';
import { AuthService } from '../../services/authService';
import { RouteService } from '../../services/routeService';
import { SyncService } from '../../services/sync/syncService';
import { AttendanceService } from '../../services/attendanceService';
import { SupabaseDbService } from '../../services/supabase/supabaseDbService';
import { TourPlanComplianceService, TourPlanComplianceResult } from '../../services/tourPlanComplianceService';
import { SyncStatusBar } from '../../components/common/SyncStatusBar';
import { UserProfile, RoutePlan, MTPDayPlan } from '../../types';

interface DashboardScreenProps {
  onNavigate: (screen: string, params?: any) => void;
  onOpenDrawer: () => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  onNavigate,
  onOpenDrawer,
}) => {
  const [user, setUser] = useState<UserProfile | null>(AuthService.getCurrentUser());
  const [activeRoute, setActiveRoute] = useState<RoutePlan | null>(null);
  const [todayMTP, setTodayMTP] = useState<MTPDayPlan | null>(null);
  const [isWorking, setIsWorking] = useState(true);
  const [punchInTime, setPunchInTime] = useState<string | null>('10:14 AM');
  const [refreshing, setRefreshing] = useState(false);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);
  const [tourCompliance, setTourCompliance] = useState<TourPlanComplianceResult | null>(
    TourPlanComplianceService.getLatestStatus()
  );

  const loadDashboardData = async () => {
    const usr = AuthService.getCurrentUser();
    setUser(usr);
    const route = await RouteService.getActiveRoute();
    setActiveRoute(route);
    const mtpDay = await RouteService.getTodayMTPDay();
    setTodayMTP(mtpDay);

    const att = await AttendanceService.getTodayAttendance();
    setIsWorking(att.isPunchedIn);
    if (att.punchInTime) {
      setPunchInTime(att.punchInTime);
    }

    try {
      const compliance = await TourPlanComplianceService.checkCompliance();
      setTourCompliance(compliance);
    } catch {}

    if (usr?.role === 'REGIONAL_MANAGER' || usr?.role === 'SUPER_ADMIN' || usr?.role === 'AREA_MANAGER') {
      try {
        const pending = await SupabaseDbService.getPendingLateLoginRequests();
        setPendingApprovalsCount(pending.length);
      } catch (e) {}
    }
  };

  useEffect(() => {
    const unsub = TourPlanComplianceService.subscribe(setTourCompliance);
    loadDashboardData();
    return unsub;
  }, []);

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

  const onRefresh = async () => {
    setRefreshing(true);
    await loadDashboardData();
    setRefreshing(false);
  };

  const handleTilePress = async (screen: string) => {
    const fieldWorkScreens = ['DOCTORS', 'FIRMS', 'VISITS', 'ORDERS', 'ATTENDANCE'];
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

  return (
    <SafeAreaView style={styles.container}>
      {/* Top Green Brand Header */}
      <View style={styles.topGreenHeader}>
        <TouchableOpacity
          style={styles.hamburgerBtn}
          onPress={onOpenDrawer}
          activeOpacity={0.7}
          hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
        >
          <Text style={styles.hamburgerText}>☰</Text>
        </TouchableOpacity>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Image
            source={require('../../../assets/icon.png')}
            style={{ width: 26, height: 26, borderRadius: 6 }}
            resizeMode="contain"
          />
          <Text style={styles.companyTitle} numberOfLines={1}>
            RepPulse
          </Text>
        </View>

        <View style={{ width: 24 }} />
      </View>

      {/* Subheader Status Bar (Dark Overlay) */}
      <View style={styles.statusSubHeader}>
        <TouchableOpacity
          style={styles.dutyToggleBtn}
          onPress={handleDutyPress}
          activeOpacity={0.8}
        >
          <Text style={styles.dutyToggleText}>
            {isWorking ? 'Stop Working' : 'Start Working'}
          </Text>
        </TouchableOpacity>

        <View style={styles.statusRightCol}>
          <Text style={styles.sinceTimeText}>
            Since : {punchInTime || '10:14 AM'}
          </Text>
          <Text style={styles.hoCityText}>HO : Silchar</Text>
        </View>
      </View>

      {/* Offline Sync Status & Quick Sync Bar */}
      <SyncStatusBar onOpenSyncCenter={() => onNavigate('SYNC_CENTER')} />

      {/* Tour Plan Compliance Banner */}
      {tourCompliance && tourCompliance.state !== 'COMPLIANT' ? (
        <View
          style={{
            marginHorizontal: 14,
            marginTop: 10,
            padding: 12,
            borderRadius: 10,
            backgroundColor:
              tourCompliance.isLocked || tourCompliance.state === 'OVERDUE' || tourCompliance.state === 'FINAL_DEADLINE'
                ? '#FEF2F2'
                : '#FFFBEB',
            borderWidth: 1,
            borderColor:
              tourCompliance.isLocked || tourCompliance.state === 'OVERDUE' || tourCompliance.state === 'FINAL_DEADLINE'
                ? '#FCA5A5'
                : '#FCD34D',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons
              name={tourCompliance.isLocked ? 'lock-closed' : 'calendar-outline'}
              size={20}
              color={
                tourCompliance.isLocked || tourCompliance.state === 'OVERDUE' || tourCompliance.state === 'FINAL_DEADLINE'
                  ? '#DC2626'
                  : '#B45309'
              }
            />
            <Text
              style={{
                flex: 1,
                fontSize: 13,
                fontWeight: '800',
                color:
                  tourCompliance.isLocked || tourCompliance.state === 'OVERDUE' || tourCompliance.state === 'FINAL_DEADLINE'
                    ? '#991B1B'
                    : '#92400E',
              }}
            >
              {tourCompliance.title}
            </Text>
          </View>
          <Text
            style={{
              fontSize: 12,
              marginTop: 4,
              lineHeight: 17,
              color:
                tourCompliance.isLocked || tourCompliance.state === 'OVERDUE' || tourCompliance.state === 'FINAL_DEADLINE'
                  ? '#7F1D1D'
                  : '#78350F',
            }}
          >
            {tourCompliance.message}
          </Text>
          <TouchableOpacity
            onPress={() => onNavigate('TOUR_PLAN')}
            activeOpacity={0.85}
            style={{
              marginTop: 10,
              alignSelf: 'flex-start',
              backgroundColor:
                tourCompliance.isLocked || tourCompliance.state === 'OVERDUE' || tourCompliance.state === 'FINAL_DEADLINE'
                  ? '#DC2626'
                  : '#2563EB',
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 8,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
              {tourCompliance.ctaLabel}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Mandatory Start Working Alert Banner for MR */}
      {user?.role === 'MEDICAL_REP' && !isWorking ? (
        <TouchableOpacity
          style={styles.mandatoryStartBanner}
          onPress={() => onNavigate('ATTENDANCE')}
          activeOpacity={0.85}
        >
          <Ionicons name="alert-circle" size={22} color="#B45309" />
          <View style={{ flex: 1 }}>
            <Text style={styles.mandatoryStartBannerTitle}>Duty Shift Not Started</Text>
            <Text style={styles.mandatoryStartBannerSub}>
              Tap to capture selfie & select your working route to unlock doctor calls & orders.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#B45309" />
        </TouchableOpacity>
      ) : null}

      {/* Dark Charcoal Action Grid */}
      <ScrollView
        contentContainerStyle={styles.scrollGridContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#34C759']} />
        }
      >
        <View style={styles.gridContainer}>
          {/* Tile 1: VISITS */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => handleTilePress('VISIT_EXECUTION_LIST')}
            activeOpacity={0.75}
          >
            <Ionicons name="location-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>VISITS</Text>
          </TouchableOpacity>

          {/* Tile 2: DOCTORS */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => handleTilePress('DOCTORS')}
            activeOpacity={0.75}
          >
            <Ionicons name="people-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>DOCTORS</Text>
          </TouchableOpacity>

          {/* Tile 3: FIRMS */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => handleTilePress('FIRMS')}
            activeOpacity={0.75}
          >
            <Ionicons name="cube-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>FIRMS</Text>
          </TouchableOpacity>

          {/* Tile 4: CALENDAR (TOUR PLAN) */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('TOUR_PLAN')}
            activeOpacity={0.75}
          >
            {tourCompliance?.requiresAction && (
              <View style={styles.tileBadgeContainer}>
                <Text style={styles.tileBadgeText}>!</Text>
              </View>
            )}
            <Ionicons name="calendar-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>CALENDAR</Text>
          </TouchableOpacity>

          {/* Tile 5: EXPENSES */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('EXPENSES')}
            activeOpacity={0.75}
          >
            <Text style={styles.rupeeIcon}>₹</Text>
            <Text style={styles.tileTitle}>EXPENSES</Text>
          </TouchableOpacity>

          {/* Tile 6: FILES */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('FILES')}
            activeOpacity={0.75}
          >
            <Ionicons name="document-text-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>FILES</Text>
          </TouchableOpacity>

          {/* Tile 7: LEAVES */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('LEAVES')}
            activeOpacity={0.75}
          >
            <Ionicons name="airplane-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>LEAVES</Text>
          </TouchableOpacity>

          {/* Tile 8: REPORTS */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('REPORTS')}
            activeOpacity={0.75}
          >
            <Ionicons name="bar-chart-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>REPORTS</Text>
          </TouchableOpacity>

          {/* Tile 9: BUSINESS */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('BUSINESS_PLAN')}
            activeOpacity={0.75}
          >
            <Ionicons name="trending-up-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>BUSINESS</Text>
          </TouchableOpacity>

          {/* Tile 10: BIRTHDAYS ANNIVERSARIES */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => {
              Alert.alert('Celebrations & Greetings', 'No doctor birthdays or clinic anniversaries scheduled for today in Barak Division.');
            }}
            activeOpacity={0.75}
          >
            <Ionicons name="gift-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitleCenter}>BIRTHDAYS{"\n"}ANNIVERSARIES</Text>
          </TouchableOpacity>

          {/* Tile 11: NOTIFICATIONS */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('NOTIFICATIONS')}
            activeOpacity={0.75}
          >
            {tourCompliance?.requiresAction && (
              <View style={styles.tileBadgeContainer}>
                <Text style={styles.tileBadgeText}>!</Text>
              </View>
            )}
            <Ionicons name="notifications-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>NOTIFICATIONS</Text>
          </TouchableOpacity>

          {/* Tile 12: TEAM & EMPLOYEES */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('TEAM_MANAGEMENT')}
            activeOpacity={0.75}
          >
            {pendingApprovalsCount > 0 && (
              <View style={styles.tileBadgeContainer}>
                <Text style={styles.tileBadgeText}>{pendingApprovalsCount}</Text>
              </View>
            )}
            <Ionicons name="people-circle-outline" size={32} color="#60A5FA" />
            <Text style={styles.tileTitleCenter}>TEAM &{"\n"}EMPLOYEES</Text>
          </TouchableOpacity>

          {/* Tile 13: MONTHLY SUMMARY */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('MONTHLY_SUMMARY')}
            activeOpacity={0.75}
          >
            <Ionicons name="pie-chart-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitleCenter}>MONTHLY{"\n"}SUMMARY</Text>
          </TouchableOpacity>

          {/* Tile 14: HOLIDAYS */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('HOLIDAYS')}
            activeOpacity={0.75}
          >
            <Ionicons name="sunny-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>HOLIDAYS</Text>
          </TouchableOpacity>

          {/* Tile 15: ORDERS */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('ORDERS')}
            activeOpacity={0.75}
          >
            <Ionicons name="cube-outline" size={32} color="#FFFFFF" />
            <Text style={styles.tileTitle}>ORDERS</Text>
          </TouchableOpacity>

          {/* Tile 16: SYNC CENTER */}
          <TouchableOpacity
            style={styles.tileCard}
            onPress={() => onNavigate('SYNC_CENTER')}
            activeOpacity={0.75}
          >
            <Ionicons name="cloud-upload-outline" size={32} color="#60A5FA" />
            <Text style={styles.tileTitle}>SYNC CENTER</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#374151',
  },
  topGreenHeader: {
    backgroundColor: '#34C759',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  hamburgerBtn: {
    padding: spacing.xs,
  },
  hamburgerText: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: 'bold',
  },
  companyTitle: {
    color: '#FFFFFF',
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.bold,
    letterSpacing: 0.5,
    flex: 1,
    marginHorizontal: spacing.sm,
  },
  statusSubHeader: {
    backgroundColor: '#1E293B',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  dutyToggleBtn: {
    paddingVertical: spacing.xs,
  },
  dutyToggleText: {
    color: '#FFFFFF',
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.bold,
  },
  statusRightCol: {
    alignItems: 'flex-end',
  },
  sinceTimeText: {
    color: '#CBD5E1',
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.medium,
  },
  hoCityText: {
    color: '#94A3B8',
    fontSize: typography.fontSize.xs,
    marginTop: 2,
  },
  scrollGridContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxxl,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  tileCard: {
    width: '48.5%',
    height: 105,
    backgroundColor: '#52525B',
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    padding: spacing.sm,
    ...shadows.card,
  },
  pendingAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#F87171',
    borderRadius: radius.lg,
    padding: 12,
    marginBottom: spacing.md,
    gap: 10,
    ...shadows.card,
  },
  alertIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#991B1B',
  },
  alertSubtitle: {
    fontSize: 11,
    color: '#7F1D1D',
    marginTop: 2,
    lineHeight: 15,
  },
  tileBadgeContainer: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: '#DC2626',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    zIndex: 10,
  },
  tileBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
  tileTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: typography.fontWeight.bold,
    marginTop: 8,
    textAlign: 'center',
    letterSpacing: 0.5,
  },
  tileTitleCenter: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: typography.fontWeight.bold,
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 14,
    letterSpacing: 0.5,
  },
  rupeeIcon: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: 'bold',
  },
  mandatoryStartBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radius.md,
    gap: 10,
  },
  mandatoryStartBannerTitle: {
    color: '#92400E',
    fontSize: 13,
    fontWeight: '800',
  },
  mandatoryStartBannerSub: {
    color: '#B45309',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
});
