import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

export interface LoginScreenCredentialProps {
  credential: string;
  pin: string;
  onChangeCredential: (value: string) => void;
  onChangePin: (value: string) => void;
  onSubmit: () => void;
  loading: boolean;
  errorMessage: string;
}

const PALETTE = {
  navyBg: '#0A1A2B',
  lanyardDark: '#173452',
  lanyardStripe: '#264E75',
  clipOuter: '#94A3B8',
  clipInner: '#CBD5E1',
  clipDark: '#475569',
  teal: '#0E7C86',
  tealPressed: '#0B666E',
  cardBg: '#FFFFFF',
  textMain: '#0B2A3B',
  textSecondary: '#3D5B6B',
  inputBg: '#F4F8FA',
  inputBorder: '#C9DCE1',
  securityBg: '#EDF5F7',
  securityGreen: '#1E9E6A',
  errorBg: '#FEF2F2',
  errorBorder: '#FECACA',
  errorText: '#B91C1C',
  footerText: '#7F99A8',
};

export const LoginScreenCredential: React.FC<LoginScreenCredentialProps> = ({
  credential,
  pin,
  onChangeCredential,
  onChangePin,
  onSubmit,
  loading,
  errorMessage,
}) => {
  const [focusedField, setFocusedField] = useState<'credential' | 'pin' | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);

  const entranceY = useRef(new Animated.Value(0)).current;
  const shakeX = useRef(new Animated.Value(0)).current;
  const prevErrorRef = useRef<string>('');
  const pinInputRef = useRef<TextInput>(null);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!mounted) return;
        setReduceMotion(Boolean(enabled));
        if (!enabled) {
          entranceY.setValue(18);
          Animated.spring(entranceY, {
            toValue: 0,
            useNativeDriver: true,
            speed: 14,
            bounciness: 5,
          }).start();
        }
      })
      .catch(() => {
        // Keep default static position if accessibility query fails
      });
    return () => {
      mounted = false;
    };
  }, [entranceY]);

  useEffect(() => {
    const trimmed = (errorMessage || '').trim();
    if (trimmed && trimmed !== prevErrorRef.current && !reduceMotion) {
      shakeX.setValue(0);
      Animated.sequence([
        Animated.timing(shakeX, { toValue: 8, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: -8, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: 6, duration: 45, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: -6, duration: 45, useNativeDriver: true }),
        Animated.timing(shakeX, { toValue: 0, duration: 40, useNativeDriver: true }),
      ]).start();
    }
    prevErrorRef.current = trimmed;
  }, [errorMessage, reduceMotion, shakeX]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor={PALETTE.navyBg} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Vertical Striped Lanyard */}
          <View style={styles.lanyardWrapper} accessible={false}>
            <View style={styles.lanyardStrap}>
              <View style={styles.lanyardStripeLeft} />
              <View style={styles.lanyardStripeRight} />
            </View>
            <View style={styles.clipBody}>
              <View style={styles.clipHighlight} />
              <View style={styles.clipClasp} />
            </View>
          </View>

          {/* Hanging Employee ID Card */}
          <Animated.View
            style={[
              styles.card,
              {
                transform: [{ translateY: entranceY }, { translateX: shakeX }],
              },
            ]}
          >
            {/* Teal ID-Card Top Band with Slot Punch */}
            <View style={styles.cardTopBand}>
              <View style={styles.cardSlotPunch} />
            </View>

            {/* Card Body */}
            <View style={styles.cardBody}>
              {/* Existing RepPulse Logo Asset */}
              <View style={styles.brandRow}>
                <Image
                  source={require('../../../assets/icon.png')}
                  style={styles.logoImage}
                  resizeMode="contain"
                  accessibilityLabel="RepPulse logo"
                />
                <Text style={styles.brandName}>RepPulse</Text>
              </View>

              <Text style={styles.heading}>Welcome back</Text>
              <Text style={styles.supportingText}>
                Sign in to continue to your RepPulse workspace.
              </Text>

              {errorMessage ? (
                <View
                  style={styles.errorBox}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                >
                  <Text style={styles.errorText}>{errorMessage}</Text>
                </View>
              ) : null}

              {/* Single Credential Field */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Employee Code or Mobile Number</Text>
                <TextInput
                  style={[
                    styles.input,
                    focusedField === 'credential' && styles.inputFocused,
                  ]}
                  value={credential}
                  onChangeText={onChangeCredential}
                  placeholder="Enter employee code or mobile number"
                  placeholderTextColor="#8AA3B0"
                  keyboardType="default"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="next"
                  onFocus={() => setFocusedField('credential')}
                  onBlur={() => setFocusedField(null)}
                  onSubmitEditing={() => pinInputRef.current?.focus()}
                  editable={!loading}
                  accessibilityLabel="Employee Code or Mobile Number"
                />
              </View>

              {/* Existing 4-Digit PIN Field */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>PIN</Text>
                <TextInput
                  ref={pinInputRef}
                  style={[
                    styles.input,
                    styles.pinInput,
                    focusedField === 'pin' && styles.inputFocused,
                  ]}
                  value={pin}
                  onChangeText={onChangePin}
                  placeholder="••••"
                  placeholderTextColor="#8AA3B0"
                  keyboardType="numeric"
                  secureTextEntry
                  maxLength={4}
                  returnKeyType="done"
                  onFocus={() => setFocusedField('pin')}
                  onBlur={() => setFocusedField(null)}
                  onSubmitEditing={() => {
                    if (!loading) onSubmit();
                  }}
                  editable={!loading}
                  accessibilityLabel="PIN"
                />
              </View>

              {/* Sign In Button */}
              <Pressable
                onPress={onSubmit}
                disabled={loading}
                accessibilityRole="button"
                accessibilityLabel={loading ? 'Signing in' : 'Sign In'}
                accessibilityState={{ disabled: loading, busy: loading }}
                style={({ pressed }) => [
                  styles.signInButton,
                  pressed && !loading && styles.signInButtonPressed,
                  loading && styles.signInButtonDisabled,
                ]}
              >
                {loading ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text style={styles.signInText}>Signing in...</Text>
                  </View>
                ) : (
                  <Text style={styles.signInText}>Sign In</Text>
                )}
              </Pressable>
            </View>

            {/* Bottom Security Strip */}
            <View style={styles.securityStrip}>
              <View style={styles.securityDot} />
              <Text style={styles.securityText}>
                Secure access for authorized field-force personnel
              </Text>
            </View>
          </Animated.View>

          {/* Footer */}
          <Text style={styles.footerText}>Powered by NLCL</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    backgroundColor: PALETTE.navyBg,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  lanyardWrapper: {
    alignItems: 'center',
    zIndex: 2,
    marginBottom: -14,
  },
  lanyardStrap: {
    width: 34,
    height: 44,
    backgroundColor: PALETTE.lanyardDark,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 5,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  lanyardStripeLeft: {
    width: 3,
    height: '100%',
    backgroundColor: PALETTE.lanyardStripe,
  },
  lanyardStripeRight: {
    width: 3,
    height: '100%',
    backgroundColor: PALETTE.lanyardStripe,
  },
  clipBody: {
    width: 28,
    height: 20,
    borderRadius: 5,
    backgroundColor: PALETTE.clipOuter,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PALETTE.clipDark,
    marginTop: -2,
  },
  clipHighlight: {
    width: 18,
    height: 4,
    borderRadius: 2,
    backgroundColor: PALETTE.clipInner,
    marginBottom: 2,
  },
  clipClasp: {
    width: 10,
    height: 6,
    borderRadius: 2,
    backgroundColor: PALETTE.clipDark,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: PALETTE.cardBg,
    borderRadius: 20,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
  },
  cardTopBand: {
    height: 44,
    backgroundColor: PALETTE.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 8,
  },
  cardSlotPunch: {
    width: 56,
    height: 10,
    borderRadius: 5,
    backgroundColor: PALETTE.navyBg,
  },
  cardBody: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 18,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  logoImage: {
    width: 36,
    height: 36,
    borderRadius: 8,
    marginRight: 10,
  },
  brandName: {
    fontSize: 18,
    fontWeight: '800',
    color: PALETTE.textMain,
    letterSpacing: 0.2,
  },
  heading: {
    fontSize: 26,
    fontWeight: '800',
    color: PALETTE.textMain,
    marginBottom: 6,
  },
  supportingText: {
    fontSize: 14,
    lineHeight: 20,
    color: PALETTE.textSecondary,
    marginBottom: 18,
  },
  errorBox: {
    backgroundColor: PALETTE.errorBg,
    borderWidth: 1,
    borderColor: PALETTE.errorBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  errorText: {
    color: PALETTE.errorText,
    fontSize: 13,
    fontWeight: '600',
  },
  fieldGroup: {
    marginBottom: 14,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: PALETTE.textMain,
    marginBottom: 6,
  },
  input: {
    height: 48,
    backgroundColor: PALETTE.inputBg,
    borderWidth: 1.5,
    borderColor: PALETTE.inputBorder,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 15,
    color: PALETTE.textMain,
  },
  pinInput: {
    letterSpacing: 4,
    fontWeight: '700',
  },
  inputFocused: {
    borderColor: PALETTE.teal,
    backgroundColor: '#FFFFFF',
  },
  signInButton: {
    height: 54,
    backgroundColor: PALETTE.teal,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  signInButtonPressed: {
    backgroundColor: PALETTE.tealPressed,
  },
  signInButtonDisabled: {
    opacity: 0.72,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  signInText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  securityStrip: {
    backgroundColor: PALETTE.securityBg,
    paddingHorizontal: 22,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#DFECEF',
  },
  securityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: PALETTE.securityGreen,
    marginRight: 10,
  },
  securityText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    color: PALETTE.textSecondary,
    fontWeight: '500',
  },
  footerText: {
    marginTop: 18,
    fontSize: 12,
    color: PALETTE.footerText,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
});
