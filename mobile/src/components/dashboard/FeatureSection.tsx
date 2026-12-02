import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export interface FeatureTileItem {
  key: string;
  label: string;
  iconName?: keyof typeof Ionicons.glyphMap;
  customIcon?: React.ReactNode;
  showBadge?: boolean;
  badgeCount?: number;
  onPress: () => void;
}

interface FeatureTileProps {
  item: FeatureTileItem;
}

export const FeatureTile: React.FC<FeatureTileProps> = ({ item }) => {
  const hasCountBadge = typeof item.badgeCount === 'number' && item.badgeCount > 0;
  return (
    <TouchableOpacity
      style={styles.tile}
      onPress={item.onPress}
      activeOpacity={0.75}
    >
      <View style={styles.iconTile}>
        {item.customIcon ? (
          item.customIcon
        ) : (
          <Ionicons
            name={item.iconName || 'ellipse-outline'}
            size={22}
            color="#0F766E"
          />
        )}
        {hasCountBadge ? (
          <View style={styles.badgeCountPill}>
            <Text style={styles.badgeCountText}>
              {item.badgeCount! > 99 ? '99+' : item.badgeCount}
            </Text>
          </View>
        ) : item.showBadge ? (
          <View style={styles.badgeDot} />
        ) : null}
      </View>
      <Text style={styles.tileLabel} numberOfLines={2}>
        {item.label}
      </Text>
    </TouchableOpacity>
  );
};

interface FeatureSectionProps {
  title: string;
  items: FeatureTileItem[];
}

export const FeatureSection: React.FC<FeatureSectionProps> = ({ title, items }) => (
  <View style={styles.sectionWrapper}>
    <Text style={styles.sectionTitle}>{title}</Text>
    <View style={styles.sectionCard}>
      {items.map((item) => (
        <FeatureTile key={item.key} item={item} />
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  sectionWrapper: {
    width: '100%',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
    marginHorizontal: 4,
    marginBottom: 6,
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'flex-start',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2,
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  iconTile: {
    position: 'relative',
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: '#E6F6F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  badgeCountPill: {
    position: 'absolute',
    top: -5,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeCountText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 12,
  },
  tileLabel: {
    marginTop: 6,
    minHeight: 28,
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 14,
    color: '#0F172A',
    textAlign: 'center',
  },
});
