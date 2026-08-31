/**
 * Unlinked Patient Onboarding Screen.
 * Displayed when a household phone account is verified via OTP but has zero linked patient records.
 * Aligned with Architecture Specification §3 & PRD.md §6.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { useSessionStore } from '../../../core/sessionStore';
import { useAuth } from '../../auth/hooks/useAuth';
import { accountPatientRepository } from '../../../storage';
import { colors, spacing, typography, layout } from '../../../core/theme';

interface UnlinkedPatientScreenProps {
  onLinkedFound?: () => void;
}

export const UnlinkedPatientScreen: React.FC<UnlinkedPatientScreenProps> = ({ onLinkedFound }) => {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const userId = useSessionStore((state) => state.userId);
  const setActivePatientId = useSessionStore((state) => state.setActivePatientId);
  const [isChecking, setIsChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleCheckRecords = async () => {
    if (!userId) return;
    setIsChecking(true);
    setStatusMessage(null);
    try {
      const linked = await accountPatientRepository.getPatientsByAccountId(userId);
      if (linked.length > 0) {
        setActivePatientId(linked[0].id);
        onLinkedFound?.();
        return;
      }
      setStatusMessage('No linked patient records found for this phone number yet. Please ask your ASHA worker to link your profile.');
    } catch {
      setStatusMessage('Error checking records. Please check your network connection and try again.');
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <AppShell>
      <AppHeader
        title={t('navigation.careJourney', { defaultValue: 'My Care' })}
        subtitle={t('auth.verifiedPhone', { defaultValue: 'Phone Verified' })}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {/* Verification Status Card */}
        <View style={styles.statusCard}>
          <View style={styles.iconCircle}>
            <AppIcon name="check" size="lg" color={colors.successText} />
          </View>
          <Text style={styles.statusTitle}>Phone Number Verified</Text>
          <Text style={styles.statusSubtitle}>No Clinical Records Linked Yet</Text>
        </View>

        {/* Guidance Section */}
        <Section>
          <SectionHeader title="HOW TO LINK YOUR HEALTH RECORDS" />
          <View style={styles.stepRow}>
            <View style={styles.stepNumberBadge}>
              <Text style={styles.stepNumberText}>1</Text>
            </View>
            <View style={styles.stepTextContainer}>
              <Text style={styles.stepHeading}>Visit Local Sub-Centre / ASHA</Text>
              <Text style={styles.stepBody}>
                Contact your assigned village ASHA worker or visit the nearest Health Sub-Centre.
              </Text>
            </View>
          </View>

          <View style={styles.stepRow}>
            <View style={styles.stepNumberBadge}>
              <Text style={styles.stepNumberText}>2</Text>
            </View>
            <View style={styles.stepTextContainer}>
              <Text style={styles.stepHeading}>ASHA-Assisted Registration</Text>
              <Text style={styles.stepBody}>
                Provide your mobile number to the ASHA worker to create or link your family health file.
              </Text>
            </View>
          </View>

          <View style={styles.stepRow}>
            <View style={styles.stepNumberBadge}>
              <Text style={styles.stepNumberText}>3</Text>
            </View>
            <View style={styles.stepTextContainer}>
              <Text style={styles.stepHeading}>Automatic Household Sync</Text>
              <Text style={styles.stepBody}>
                Once registered, all clinical visits, prescriptions, and referrals will appear here instantly.
              </Text>
            </View>
          </View>
        </Section>

        {Boolean(statusMessage) && (
          <View style={styles.messageBanner}>
            <Text style={styles.messageText}>{statusMessage}</Text>
          </View>
        )}

        {/* Actions */}
        <View style={styles.actions}>
          <AppButton
            title={isChecking ? 'Checking Records...' : 'Check for Linked Records'}
            onPress={handleCheckRecords}
            isLoading={isChecking}
            style={styles.primaryBtn}
          />
          <AppButton
            title="Sign Out"
            variant="outline"
            onPress={logout}
            style={styles.secondaryBtn}
          />
        </View>
      </ScrollView>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  content: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
  },
  statusCard: {
    backgroundColor: colors.surface,
    padding: spacing.lg,
    borderRadius: layout.borderRadiusLg,
    alignItems: 'center',
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  statusTitle: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  statusSubtitle: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  stepNumberBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
    marginTop: 2,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  stepNumberText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 13,
  },
  stepTextContainer: {
    flex: 1,
  },
  stepHeading: {
    ...typography.bodyMedium,
    fontWeight: '600',
    color: colors.textPrimary,
    fontSize: 14,
  },
  stepBody: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 2,
  },
  messageBanner: {
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.md,
    alignItems: 'center',
  },
  messageText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
  },
  actions: {
    marginTop: spacing.sm,
  },
  primaryBtn: {
    marginBottom: spacing.sm,
  },
  secondaryBtn: {
    marginTop: 4,
  },
});
